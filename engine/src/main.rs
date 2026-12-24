use clap::Parser;
use simulado_engine::{plan::Options, report};

/// Simula congelamento e confisco pelo emissor numa cópia de um pool Blend v2.
#[derive(Parser)]
#[command(version)]
struct Args {
    /// Configuração do pool, gerada por `reader/`
    config: std::path::PathBuf,
    /// Garantia em teste: código ou endereço do contrato
    #[arg(long)]
    asset: String,
    /// Ativo emprestado
    #[arg(long, default_value = "USDC")]
    debt: String,
    /// Total depositado da garantia, em dólares
    #[arg(long, default_value_t = 100_000, value_parser = clap::value_parser!(u64).range(100..=1_000_000_000))]
    size_usd: u64,
    /// Fator de garantia proposto, de 0 a 1. Sem ele, vale o do pool
    #[arg(long, value_parser = factor)]
    c_factor: Option<u32>,
}

fn factor(s: &str) -> Result<u32, String> {
    match s.parse::<f64>() {
        Ok(v) if v > 0.0 && v <= 1.0 => Ok((v * 1e7).round() as u32),
        _ => Err("use um número maior que 0 e até 1".into()),
    }
}

fn main() {
    let a = Args::parse();
    let run = || -> Result<String, String> {
        let config = std::fs::read_to_string(&a.config).map_err(|e| format!("{}: {e}", a.config.display()))?;
        let options = Options { asset: a.asset, debt: a.debt, size_usd: a.size_usd, c_factor: a.c_factor };
        let report = report::build(&config, &options)?;
        serde_json::to_string_pretty(&report).map_err(|e| e.to_string())
    };
    match run() {
        Ok(json) => println!("{json}"),
        Err(e) => {
            eprintln!("erro: {e}");
            std::process::exit(1);
        }
    }
}
