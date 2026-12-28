//! Registro de relatórios: prova que um autor publicou exatamente aquele arquivo, e quando.
//!
//! Não há dono nem atualização. O contrato não diz que o relatório está certo, só que ele não
//! mudou desde o registro.
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env, String,
};

/// Um dia em ledgers, a 5 segundos cada. Registrar ou renovar garante 120 dias de vida.
const DAY: u32 = 17_280;
const KEEP: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 90 * DAY;
const MAX_ENGINE_LEN: u32 = 64;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyPublished = 1,
    InvalidEngine = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    /// Pool testado. Pode ser de outra rede, então o contrato não tenta chamá-lo.
    pub pool: Address,
    /// Ativo dado como garantia.
    pub asset: Address,
    /// SHA-256 da configuração do pool usada no teste.
    pub config_hash: BytesN<32>,
    /// Nome e versão do motor, como em `simulado-engine/0.1.0`.
    pub engine: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub report: Report,
    pub ledger: u32,
    pub timestamp: u64,
}

/// O autor faz parte da chave. Assim ninguém bloqueia um registro alheio copiando o hash antes.
#[contracttype]
enum Key {
    Record(Address, BytesN<32>),
}

#[contractevent]
pub struct Published {
    #[topic]
    pub pool: Address,
    #[topic]
    pub author: Address,
    pub report_hash: BytesN<32>,
    pub asset: Address,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    /// Registra o SHA-256 dos bytes do relatório em nome de `author`.
    pub fn publish(env: Env, author: Address, report_hash: BytesN<32>, report: Report) -> Result<Record, Error> {
        author.require_auth();
        if report.engine.is_empty() || report.engine.len() > MAX_ENGINE_LEN {
            return Err(Error::InvalidEngine);
        }
        let key = Key::Record(author.clone(), report_hash.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyPublished);
        }
        let record = Record {
            ledger: env.ledger().sequence(),
            timestamp: env.ledger().timestamp(),
            report,
        };
        env.storage().persistent().set(&key, &record);
        Self::keep_alive(&env, &key);
        Published {
            pool: record.report.pool.clone(),
            author,
            report_hash,
            asset: record.report.asset.clone(),
        }
        .publish(&env);
        Ok(record)
    }

    /// Devolve o registro, se `author` publicou esse hash.
    pub fn get(env: Env, author: Address, report_hash: BytesN<32>) -> Option<Record> {
        env.storage().persistent().get(&Key::Record(author, report_hash))
    }

    /// Prolonga a vida de um registro. Qualquer pessoa pode pagar por isso.
    pub fn renew(env: Env, author: Address, report_hash: BytesN<32>) -> bool {
        let key = Key::Record(author, report_hash);
        let exists = env.storage().persistent().has(&key);
        if exists {
            Self::keep_alive(&env, &key);
        }
        exists
    }
}

impl Registry {
    fn keep_alive(env: &Env, key: &Key) {
        env.storage().persistent().extend_ttl(key, RENEW_BELOW, KEEP);
        env.storage().instance().extend_ttl(RENEW_BELOW, KEEP);
    }
}

#[cfg(test)]
mod test;
