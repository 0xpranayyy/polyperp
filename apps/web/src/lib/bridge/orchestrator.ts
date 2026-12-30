import { isFinished, type FundingOp } from './ops';
import { pollBridge, reconcile, refreshPerpsDeposit, refreshPerpsWithdrawal, type FundingDeps } from './flows';

export type FundingProvider = FundingDeps['bridge'];

// Only read operations are permitted in the background. Each signed handoff
// stays attached to the reviewed operation and an explicit wallet action.
export class FundingOrchestrator {
  private readonly checking = new Set<string>();
  constructor(private readonly deps: FundingDeps) {}

  async refresh(op: FundingOp) {
    const { deps } = this;
    if (
      this.checking.has(op.id) ||
      op.action ||
      op.stage === 'failed' ||
      deps.perps.currentWallet()?.toLowerCase() !== op.polymarketWallet.toLowerCase()
    )
      return;
    this.checking.add(op.id);
    try {
      if (op.needsCheck) {
        const hasReference = op.kind === 'withdraw' ? op.perpsWithdrawalId : op.perpsTxHash;
        if (hasReference || (op.bridgeAddress && op.error?.stage !== 'perps-deposit')) {
          await reconcile(deps, op.id);
        }
        return;
      }
      if (isFinished(op)) return;
      if (op.kind === 'withdraw' && op.stage === 'perps-withdrawing') await refreshPerpsWithdrawal(deps, op.id);
      else if (op.kind === 'deposit' && op.stage === 'perps-pending') await refreshPerpsDeposit(deps, op.id);
      else await pollBridge(deps, op.id);
    } finally {
      this.checking.delete(op.id);
    }
  }
}
