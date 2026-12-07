//! Configuración del servicio por variables de entorno (spec 2.1).
//!
//! Los valores tienen un predeterminado seguro; nunca se guardan secretos en
//! el repositorio.

use std::{env, error::Error, fmt, str::FromStr};

/// Intervalo, en segundos, para reponer una petición del límite por origen.
pub const RATE_LIMIT_PERIOD_ENV: &str = "API_RATE_LIMIT_PERIOD_SECONDS";
/// Peticiones permitidas por ráfaga y origen.
pub const RATE_LIMIT_BURST_ENV: &str = "API_RATE_LIMIT_BURST";

/// Una reposición por segundo.
pub const DEFAULT_RATE_LIMIT_PERIOD_SECONDS: u64 = 1;
/// Ráfaga suficiente para la carga normal del frontend.
pub const DEFAULT_RATE_LIMIT_BURST: u32 = 60;

/// Configuración del servicio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Config {
    rate_limit_period_seconds: u64,
    rate_limit_burst: u32,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            rate_limit_period_seconds: DEFAULT_RATE_LIMIT_PERIOD_SECONDS,
            rate_limit_burst: DEFAULT_RATE_LIMIT_BURST,
        }
    }
}

impl Config {
    /// Valida y crea la configuración. Ningún valor puede ser cero.
    pub fn new(rate_limit_period_seconds: u64, rate_limit_burst: u32) -> Result<Self, ConfigError> {
        if rate_limit_period_seconds == 0 {
            return Err(ConfigError::ZeroPeriod);
        }
        if rate_limit_burst == 0 {
            return Err(ConfigError::ZeroBurst);
        }

        Ok(Self {
            rate_limit_period_seconds,
            rate_limit_burst,
        })
    }

    /// Lee la configuración del entorno; usa los predeterminados si faltan.
    pub fn from_env() -> Result<Self, ConfigError> {
        let period = match env::var(RATE_LIMIT_PERIOD_ENV) {
            Ok(value) => parse_number(RATE_LIMIT_PERIOD_ENV, value)?,
            Err(env::VarError::NotPresent) => DEFAULT_RATE_LIMIT_PERIOD_SECONDS,
            Err(env::VarError::NotUnicode(_)) => {
                return Err(ConfigError::InvalidUtf8 {
                    name: RATE_LIMIT_PERIOD_ENV,
                });
            }
        };

        let burst = match env::var(RATE_LIMIT_BURST_ENV) {
            Ok(value) => parse_number(RATE_LIMIT_BURST_ENV, value)?,
            Err(env::VarError::NotPresent) => DEFAULT_RATE_LIMIT_BURST,
            Err(env::VarError::NotUnicode(_)) => {
                return Err(ConfigError::InvalidUtf8 {
                    name: RATE_LIMIT_BURST_ENV,
                });
            }
        };

        Self::new(period, burst)
    }

    /// Segundos entre reposiciones del límite.
    pub fn rate_limit_period_seconds(&self) -> u64 {
        self.rate_limit_period_seconds
    }

    /// Peticiones permitidas por ráfaga y origen.
    pub fn rate_limit_burst(&self) -> u32 {
        self.rate_limit_burst
    }
}

fn parse_number<T: FromStr>(name: &'static str, value: String) -> Result<T, ConfigError> {
    value
        .trim()
        .parse()
        .map_err(|_| ConfigError::Invalid { name, value })
}

/// Errores de configuración, con mensaje en español.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConfigError {
    /// El intervalo del límite debe ser mayor que cero.
    ZeroPeriod,
    /// La ráfaga del límite debe ser mayor que cero.
    ZeroBurst,
    /// La variable no es un número válido.
    Invalid {
        /// Nombre de la variable.
        name: &'static str,
        /// Valor recibido.
        value: String,
    },
    /// La variable no es texto UTF-8 válido.
    InvalidUtf8 {
        /// Nombre de la variable.
        name: &'static str,
    },
}

impl fmt::Display for ConfigError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::ZeroPeriod => {
                write!(formatter, "el intervalo del límite debe ser mayor que cero")
            }
            Self::ZeroBurst => {
                write!(formatter, "la ráfaga del límite debe ser mayor que cero")
            }
            Self::Invalid { name, value } => {
                write!(
                    formatter,
                    "la variable {name} no es un número válido: {value}"
                )
            }
            Self::InvalidUtf8 { name } => {
                write!(formatter, "la variable {name} no es texto UTF-8 válido")
            }
        }
    }
}

impl Error for ConfigError {}

#[cfg(test)]
mod tests {
    use std::error::Error;

    use super::{Config, ConfigError, DEFAULT_RATE_LIMIT_BURST, DEFAULT_RATE_LIMIT_PERIOD_SECONDS};

    #[test]
    fn los_predeterminados_son_seguros() {
        let config = Config::default();
        assert_eq!(
            config.rate_limit_period_seconds(),
            DEFAULT_RATE_LIMIT_PERIOD_SECONDS
        );
        assert_eq!(config.rate_limit_burst(), DEFAULT_RATE_LIMIT_BURST);
    }

    #[test]
    fn rechaza_intervalo_cero() -> Result<(), Box<dyn Error>> {
        assert_eq!(Config::new(0, 10), Err(ConfigError::ZeroPeriod));
        Ok(())
    }

    #[test]
    fn rechaza_rafaga_cero() -> Result<(), Box<dyn Error>> {
        assert_eq!(Config::new(1, 0), Err(ConfigError::ZeroBurst));
        Ok(())
    }

    #[test]
    fn acepta_valores_positivos() -> Result<(), Box<dyn Error>> {
        let config = Config::new(2, 5)?;
        assert_eq!(config.rate_limit_period_seconds(), 2);
        assert_eq!(config.rate_limit_burst(), 5);
        Ok(())
    }

    #[test]
    fn el_error_esta_en_espanol() {
        let message = ConfigError::ZeroBurst.to_string();
        assert!(message.contains("ráfaga"));
        assert!(!message.contains("burst"));
    }
}
