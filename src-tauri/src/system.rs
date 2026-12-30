//! Hardware detection used to pick sensible engine defaults.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub logical_cores: usize,
    pub physical_cores: Option<usize>,
    pub total_memory_mb: u64,
    pub available_memory_mb: u64,
    pub cpu_brand: String,
    pub cpu_features: Vec<String>,
    pub os: String,
    pub arch: String,
}

pub fn detect() -> SystemInfo {
    use sysinfo::{CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};
    let sys = System::new_with_specifics(
        RefreshKind::nothing()
            .with_memory(MemoryRefreshKind::everything())
            .with_cpu(CpuRefreshKind::nothing()),
    )
    .ok();
    let logical = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
    let brand = sys
        .as_ref()
        .and_then(|s| s.cpus().first().map(|c| c.brand().trim().to_string()))
        .unwrap_or_default();
    SystemInfo {
        logical_cores: logical,
        physical_cores: System::physical_core_count().ok(),
        total_memory_mb: sys.as_ref().map(|s| s.total_memory()).unwrap_or(0) / (1024 * 1024),
        available_memory_mb: sys.as_ref().map(|s| s.available_memory()).unwrap_or(0) / (1024 * 1024),
        cpu_brand: brand,
        cpu_features: cpu_features(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
fn cpu_features() -> Vec<String> {
    let mut f = vec![];
    if std::arch::is_x86_feature_detected!("sse4.1") {
        f.push("SSE4.1".into());
    }
    if std::arch::is_x86_feature_detected!("popcnt") {
        f.push("POPCNT".into());
    }
    if std::arch::is_x86_feature_detected!("avx2") {
        f.push("AVX2".into());
    }
    if std::arch::is_x86_feature_detected!("bmi2") {
        f.push("BMI2".into());
    }
    if std::arch::is_x86_feature_detected!("avx512f") {
        f.push("AVX-512".into());
    }
    if std::arch::is_x86_feature_detected!("avx512vnni") {
        f.push("VNNI".into());
    }
    f
}

#[cfg(not(any(target_arch = "x86", target_arch = "x86_64")))]
fn cpu_features() -> Vec<String> {
    vec![]
}
