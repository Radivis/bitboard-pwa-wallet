use crate::api_types::{
    OperatorConfigDiffResultDto, OperatorInfoViewDto, OperatorSyncResultDto, OperatorTrustStatusDto,
};
use crate::cached_operator_info::CachedOperatorInfoRecord;
use crate::error::{ArkResult, ArkWasmError};
use crate::operator_config_diff::operator_config_diff;

use super::ArkadeSession;

impl ArkadeSession {
    pub fn operator_trust_status(&self) -> OperatorTrustStatusDto {
        let accepted = self.wallet_db.cached_operator_info();
        let pending = self.wallet_db.pending_operator_info();
        let operator_trust_pending = self.wallet_db.operator_trust_pending();
        let active = self.autonomous_mode();
        OperatorTrustStatusDto {
            operator_trust_pending,
            reviewing_in_autonomous: operator_trust_pending && active,
            accepted_digest: accepted.as_ref().map(|info| info.digest.clone()),
            pending_digest: pending.as_ref().map(|info| info.digest.clone()),
        }
    }

    pub fn operator_config_diff(&self) -> ArkResult<OperatorConfigDiffResultDto> {
        if !self.wallet_db.operator_trust_pending() {
            return Ok(OperatorConfigDiffResultDto {
                entries: Vec::new(),
            });
        }
        let accepted = self.wallet_db.cached_operator_info().ok_or_else(|| {
            ArkWasmError::Snapshot("accepted operator info missing while trust is pending".into())
        })?;
        let pending = self.wallet_db.pending_operator_info().ok_or_else(|| {
            ArkWasmError::Snapshot("pending operator info missing while trust is pending".into())
        })?;
        Ok(OperatorConfigDiffResultDto {
            entries: operator_config_diff(&accepted, &pending),
        })
    }

    pub fn operator_info_view(&self) -> OperatorInfoViewDto {
        crate::operator_config_diff::operator_info_view(
            self.wallet_db.cached_operator_info().as_ref(),
            self.wallet_db.pending_operator_info().as_ref(),
            self.wallet_db.operator_trust_pending(),
        )
    }

    pub async fn accept_pending_operator_config(&self) -> ArkResult<OperatorSyncResultDto> {
        if !self.wallet_db.operator_trust_pending() {
            return Err(ArkWasmError::Snapshot(
                "no pending operator config to accept".into(),
            ));
        }
        let pending = self.wallet_db.pending_operator_info().ok_or_else(|| {
            ArkWasmError::Snapshot("pending operator info missing while trust is pending".into())
        })?;
        if self.autonomous_mode() {
            self.exit_autonomous_mode_for_trust_accept().await?;
        }
        self.client
            .refresh_server_info()
            .await
            .map_err(ArkWasmError::Client)?;
        let live_server_info = self.client.server_info_snapshot()?;
        if pending.digest != live_server_info.digest {
            self.stage_operator_trust_from_server_info(&live_server_info);
            return Err(ArkWasmError::OperatorTrustPendingDigestChanged);
        }
        self.wallet_db.set_cached_operator_info(pending);
        self.wallet_db.clear_operator_trust_state();
        self.sync_with_operator().await
    }

    pub async fn review_operator_config_in_autonomous_mode(&self) -> ArkResult<()> {
        if !self.wallet_db.operator_trust_pending() {
            return Err(ArkWasmError::Snapshot(
                "operator trust is not pending".into(),
            ));
        }
        self.enter_autonomous_mode().await?;
        Ok(())
    }

    pub(crate) async fn exit_autonomous_mode_for_trust_accept(&self) -> ArkResult<()> {
        if !self.autonomous_mode() {
            return Ok(());
        }
        self.set_autonomous_mode(false);
        self.refresh_operator_info_after_leaving_autonomous(false)
            .await
    }

    pub(crate) fn stage_operator_trust_from_server_info(
        &self,
        server_info: &ark_core::server::Info,
    ) {
        self.wallet_db
            .stage_operator_trust_pending(CachedOperatorInfoRecord::from_server_info(server_info));
    }

    pub(crate) fn should_block_sync_persist_for_operator_trust(&self, new_digest: &str) -> bool {
        crate::operator_config_diff::should_block_sync_persist_for_operator_trust(
            self.wallet_db.operator_trust_pending(),
            self.wallet_db.cached_operator_info().as_ref(),
            new_digest,
        )
    }
}
