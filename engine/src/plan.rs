//! Traduz a configuração do pool nas posições que os quatro cenários usam.
use serde::Serialize;

use crate::config::{Config, Pool, Powers, Reserve};
use crate::world::SCALAR_7;

pub struct Options {
    pub asset: String,
    pub debt: String,
    /// Valor total depositado do ativo em teste, em dólares inteiros.
    pub size_usd: u64,
    /// Fator de garantia proposto, com 7 casas. Sem ele, vale o do pool.
    pub c_factor: Option<u32>,
}

/// O que o motor mudou em relação ao pool lido.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Adjustment {
    CollateralFactor { asset: String, pool: String, test: String },
    ReserveEnabled { asset: String },
    PoolActivated { status: u32 },
}

pub struct Plan {
    pub powers: Powers,
    pub oracle_decimals: u32,
    pub backstop_take_rate: u32,
    pub max_positions: u32,
    pub min_collateral: i128,
    pub collateral_config: Config,
    pub debt_config: Config,
    pub collateral_price: i128,
    pub debt_price: i128,
    pub holder_collateral: i128,
    pub borrower_collateral: i128,
    pub lender_supply: i128,
    pub initial_borrow: i128,
    /// Segundo empréstimo, tentado depois do evento.
    pub extra_borrow: i128,
    pub adjustments: Vec<Adjustment>,
}

fn find<'a>(pool: &'a Pool, name: &str) -> Result<&'a Reserve, String> {
    let mut found = pool.reserves.iter().filter(|r| r.code == name || r.asset == name);
    match (found.next(), found.next()) {
        (Some(r), None) => Ok(r),
        (Some(_), Some(_)) => Err(format!("há mais de um {name} no pool; use o endereço")),
        _ => {
            let codes: Vec<_> = pool.reserves.iter().map(|r| r.code.as_str()).collect();
            Err(format!("{name} não está no pool; opções: {}", codes.join(", ")))
        }
    }
}

fn price(r: &Reserve) -> Result<i128, String> {
    r.price.filter(|p| *p > 0).ok_or(format!("o oráculo do pool não tem preço para {}", r.code))
}

impl Plan {
    pub fn new<'a>(pool: &'a Pool, o: &Options) -> Result<(Plan, Reserves<'a>), String> {
        if pool.schema != 1 {
            return Err(format!("formato de configuração {} desconhecido", pool.schema));
        }
        let (collateral, debt) = (find(pool, &o.asset)?, find(pool, &o.debt)?);
        if std::ptr::eq(collateral, debt) {
            return Err("a garantia e o ativo emprestado precisam ser diferentes".into());
        }
        if collateral.powers.is_none() {
            return Err(format!("{} não tem emissor clássico, então não há congelamento nem confisco a simular", collateral.code));
        }
        for r in [collateral, debt] {
            if r.config.decimals != 7 {
                return Err(format!("{} tem {} casas decimais; o motor só cobre ativos clássicos, com 7", r.code, r.config.decimals));
            }
        }

        let mut adjustments = vec![];
        let mut collateral_config = collateral.config.clone();
        let mut debt_config = debt.config.clone();
        if let Some(c) = o.c_factor.filter(|c| *c != collateral_config.c_factor) {
            adjustments.push(Adjustment::CollateralFactor {
                asset: collateral.code.clone(),
                pool: decimal(collateral_config.c_factor.into()),
                test: decimal(c.into()),
            });
            collateral_config.c_factor = c;
        }
        for (r, config) in [(collateral, &mut collateral_config), (debt, &mut debt_config)] {
            if !config.enabled {
                adjustments.push(Adjustment::ReserveEnabled { asset: r.code.clone() });
                config.enabled = true;
            }
        }
        if pool.status != 0 {
            adjustments.push(Adjustment::PoolActivated { status: pool.status });
        }
        if collateral_config.c_factor == 0 {
            return Err(format!("{} não vale como garantia neste pool (fator 0). Para testar uma listagem, use --c-factor 0.75", collateral.code));
        }
        if debt_config.l_factor == 0 {
            return Err(format!("{} não pode ser emprestado neste pool", debt.code));
        }

        let factor = i128::from(collateral_config.c_factor) * i128::from(debt_config.l_factor) / SCALAR_7;
        if factor > 9_800_000 {
            return Err("com fatores multiplicados acima de 98%, não sobra margem para uma liquidação que cubra a dívida".into());
        }

        let (collateral_price, debt_price) = (price(collateral)?, price(debt)?);
        let unit = 10i128.pow(pool.oracle_decimals);
        let total = i128::from(o.size_usd) * SCALAR_7 * unit / collateral_price;
        // 85% é do devedor; o resto é de quem só depositou o ativo.
        let borrower_collateral = total * 85 / 100;
        let capacity = borrower_collateral * collateral_price / debt_price
            * i128::from(collateral_config.c_factor) / SCALAR_7
            * i128::from(debt_config.l_factor) / SCALAR_7;
        // Com o dobro da dívida depositado, o teste não esbarra no limite de uso do pool.
        let lender_supply = capacity * 2 * SCALAR_7 / i128::from(debt_config.max_util);
        for (r, config, amount) in [(collateral, &collateral_config, total), (debt, &debt_config, lender_supply)] {
            if amount > config.supply_cap {
                return Err(format!(
                    "o teste depositaria {} {}, acima do teto de {}; use um --size-usd menor",
                    decimal(amount), r.code, decimal(config.supply_cap),
                ));
            }
        }

        let plan = Plan {
            powers: collateral.effective_powers(),
            oracle_decimals: pool.oracle_decimals,
            backstop_take_rate: pool.backstop_take_rate,
            max_positions: pool.max_positions,
            min_collateral: pool.min_collateral,
            holder_collateral: total - borrower_collateral,
            borrower_collateral,
            lender_supply,
            initial_borrow: capacity / 2,
            extra_borrow: capacity * 2 / 5,
            collateral_config, debt_config, collateral_price, debt_price, adjustments,
        };
        Ok((plan, Reserves { collateral, debt }))
    }

    pub fn collateral_usd(&self, amount: i128) -> i128 {
        amount * self.collateral_price / 10i128.pow(self.oracle_decimals)
    }
    pub fn debt_usd(&self, amount: i128) -> i128 {
        amount * self.debt_price / 10i128.pow(self.oracle_decimals)
    }

    /// Preço que torna a posição liquidável mas ainda deixa a garantia valendo mais que a
    /// dívida. Num pool saudável, a liquidação nesse ponto cobre tudo.
    pub fn liquidation_price(&self, debt: i128) -> i128 {
        let factor = i128::from(self.collateral_config.c_factor) * i128::from(self.debt_config.l_factor) / SCALAR_7;
        let coverage = SCALAR_7 + (SCALAR_7 - factor) * 45 / 100;
        debt * self.debt_price / self.borrower_collateral * coverage / SCALAR_7
    }
}

pub struct Reserves<'a> {
    pub collateral: &'a Reserve,
    pub debt: &'a Reserve,
}

/// Valor de 7 casas como texto, sem passar por ponto flutuante.
pub fn decimal(v: i128) -> String {
    let (sign, v) = (if v < 0 { "-" } else { "" }, v.unsigned_abs());
    format!("{sign}{}.{:07}", v / 10_000_000, v % 10_000_000)
}
