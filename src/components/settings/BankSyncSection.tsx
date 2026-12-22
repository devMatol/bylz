import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Building2,
  RefreshCw,
  Link2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Zap,
  RotateCcw,
} from "lucide-react";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../ui/Toast";
import { formatAmount, cn } from "../../lib/utils";
import { formatDateShort } from "../../lib/date";
import { canUseFeature } from "../../lib/planLimits";
import { UpgradeModal } from "../shared/UpgradeModal";
import {
  fetchBankConnections,
  fetchBankTransactions,
  exchangeEnableBankingCode,
  triggerBankSync,
  manualMatchBankTransaction,
  ignoreBankTransaction,
  undoBankMatch,
  disconnectBankConnection,
  fetchInvoices,
} from "../../lib/api";
import type { BankConnection, BankTransaction, Invoice } from "../../types/database";

export function BankSyncSection() {
  const { profile, company } = useAuth();
  const { toast } = useToast();

  const [connections, setConnections] = useState<BankConnection[]>([]);
  const [transactions, setTransactions] = useState<Array<BankTransaction & { matched_invoice_number?: string }>>([]);
  const [, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const canUseBankSync = canUseFeature(profile?.plan, "paymentLinks");

  // Manual Match Modal State
  const [matchModalOpen, setMatchModalOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<BankTransaction | null>(null);
  const [pendingInvoices, setPendingInvoices] = useState<Invoice[]>([]);
  const [, setMatchingBusy] = useState(false);
  const [showAutoMatched, setShowAutoMatched] = useState(false);

  const loadData = useCallback(async () => {
    if (!company) return;
    setLoading(true);
    try {
      const [conns, txData] = await Promise.all([
        fetchBankConnections(company.id),
        fetchBankTransactions(company.id),
      ]);
      setConnections(conns);
      setTransactions(txData.transactions);
    } catch (err: any) {
      console.warn("Error loading bank sync data:", err);
    } finally {
      setLoading(false);
    }
  }, [company]);

  useEffect(() => {
    void loadData();

    // Handle Enable Banking OAuth callback code
    const params = new URLSearchParams(window.location.search);
    const authCode = params.get("code");
    const enablebankingSuccess = params.get("enablebanking");
    const mockBankName = params.get("mock_bank");

    if (authCode) {
      void (async () => {
        try {
          toast("Finalisation de la connexion bancaire...", "info");
          const res = await exchangeEnableBankingCode(authCode);
          toast(`Compte bancaire (${res.bank_name || "Hello Bank"}) connecté et synchronisé avec succès !`, "success");
          window.history.replaceState({}, document.title, window.location.pathname);
          void loadData();
        } catch (err: any) {
          toast(err.message || "Erreur lors de la synchronisation bancaire.", "danger");
        }
      })();
    } else if (enablebankingSuccess || mockBankName) {
      toast(`Compte bancaire (${mockBankName || "Hello Bank"}) connecté avec succès !`, "success");
      window.history.replaceState({}, document.title, window.location.pathname);
      void loadData();
    }
  }, [loadData, toast]);

  const handleTriggerSync = async () => {
    if (!company) return;
    setSyncing(true);
    try {
      const res = await triggerBankSync(company.id);
      toast(
        `Synchronisation terminée : ${res.totalSyncedTransactions} transaction(s) analysée(s), ${res.autoMatchedCount} facture(s) rapprochée(s) !`,
        "success"
      );
      void loadData();
    } catch (err: any) {
      toast(err.message || "Erreur de synchronisation", "danger");
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenManualMatch = async (tx: BankTransaction) => {
    if (!company) return;
    setSelectedTx(tx);
    setMatchModalOpen(true);
    try {
      const invs = await fetchInvoices(company.id, "pending");
      setPendingInvoices(invs);
    } catch (err: any) {
      toast(err.message || "Erreur lors de la récupération des factures", "danger");
    }
  };

  const handleConfirmManualMatch = async (invoiceId: string) => {
    if (!company || !selectedTx) return;
    setMatchingBusy(true);
    try {
      await manualMatchBankTransaction(company.id, selectedTx.id, invoiceId);
      toast("Facture rapprochée manuellement avec succès !", "success");
      setMatchModalOpen(false);
      setSelectedTx(null);
      void loadData();
    } catch (err: any) {
      toast(err.message || "Erreur de rapprochement", "danger");
    } finally {
      setMatchingBusy(false);
    }
  };

  const handleIgnoreTx = async (txId: string) => {
    try {
      await ignoreBankTransaction(txId);
      toast("Transaction ignorée", "info");
      void loadData();
    } catch (err: any) {
      toast(err.message || "Erreur", "danger");
    }
  };

  const handleUndoMatch = async (txId: string) => {
    try {
      const res = await undoBankMatch(txId);
      if (res?.warning) {
        toast(res.warning, "warning");
      } else {
        toast("Rapprochement annulé avec écriture de contre-passation.", "success");
      }
      void loadData();
    } catch (err: any) {
      toast(err.message || "Erreur lors de l'annulation", "danger");
    }
  };

  const handleDisconnect = async (connId: string) => {
    if (!company) return;
    try {
      await disconnectBankConnection(company.id, connId);
      toast("Compte bancaire déconnecté.", "success");
      void loadData();
    } catch (err: any) {
      toast(err.message || "Erreur de déconnexion", "danger");
    }
  };

  const unmatchedTransactions = transactions.filter((t) => t.match_status === "unmatched");
  const matchedTransactions = transactions.filter(
    (t) => t.match_status === "auto_matched" || t.match_status === "manual_matched"
  );

  return (
    <Card className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h3 className="text-lg font-black text-text tracking-tight flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            <span>Rapprochement Bancaire Automatique</span>
          </h3>
          <p className="text-xs text-muted mt-1">
            Connectez votre compte professionnel pour que vos factures soient automatiquement marquées payées dès la réception du virement.
          </p>
        </div>

        {connections.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTriggerSync}
            loading={syncing}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            className="text-xs"
          >
            Synchroniser maintenant
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled
            title="La connexion bancaire automatique sera bientôt disponible"
            className="text-xs font-semibold whitespace-nowrap opacity-75 cursor-not-allowed"
          >
            Bientôt disponible
          </Button>
        )}
      </div>

      {connections.length === 0 && (
        <div className="p-3.5 rounded-xl border border-border bg-surface-hover/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-text">
            La synchronisation bancaire automatique arrive bientôt. Pour afficher votre RIB sur vos factures dès maintenant, renseignez votre IBAN, BIC et titulaire dans Paramètres.
          </span>
          <Link
            to="/settings?tab=company#bank-rib"
            className="text-primary font-semibold hover:underline whitespace-nowrap"
          >
            Renseigner mon RIB →
          </Link>
        </div>
      )}

      {/* Visual Workflow Steps & Security Guarantee */}
      <div className="p-4 rounded-card bg-surface-hover/40 border border-border space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-xl bg-surface border border-border flex flex-col items-center">
            <span className="text-xs font-bold text-muted uppercase">1. Émission</span>
            <p className="text-xs font-bold text-text mt-1">Facture envoyée au client</p>
          </div>
          <div className="p-3 rounded-xl bg-surface border border-border flex flex-col items-center">
            <span className="text-xs font-bold text-muted uppercase">2. Virement bancaire</span>
            <p className="text-xs font-bold text-text mt-1">Détection auto du virement</p>
          </div>
          <div className="p-3 rounded-xl bg-surface border border-border flex flex-col items-center">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase">3. Payée</span>
            <p className="text-xs font-bold text-text mt-1">Rapprochement sans effort</p>
          </div>
        </div>

        <div className="flex items-center space-x-2 text-[11px] text-muted">
          <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          <span>
            <strong>Connexion sécurisée :</strong> Vos identifiants bancaires ne transitent jamais par Bylz. La synchronisation s'effectue via notre partenaire Bridge (établissement régulé par l'ACPR).
          </span>
        </div>
      </div>

      {/* Pro Plan Tease Banner if not Pro */}
      {!canUseBankSync && (
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <Zap className="w-5 h-5 text-amber-500 animate-pulse flex-shrink-0" />
            <div>
              <p className="font-bold text-sm text-text">Fonctionnalité exclusive au Plan PRO</p>
              <p className="text-xs text-muted">
                Passez au Plan Pro pour débloquer la synchronisation bancaire automatique et les paiements Stripe.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setUpgradeModalOpen(true)}
            className="text-xs font-bold whitespace-nowrap"
          >
            Débloquer avec le Plan Pro
          </Button>
        </div>
      )}

      {/* Connected Bank Accounts */}
      {connections.length > 0 && (
        <div className="space-y-3">
          {connections.some((c) => {
            const lastSync = c.last_synced_at ? new Date(c.last_synced_at) : null;
            return lastSync ? Math.floor((Date.now() - lastSync.getTime()) / (1000 * 60 * 60 * 24)) > 7 : false;
          }) && (
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 font-medium">
                <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
                <span>
                  <strong>Attention :</strong> La dernière synchronisation bancaire date de plus de 7 jours. Cliquez sur « Synchroniser maintenant » pour mettre à jour vos encaissements.
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleTriggerSync}
                loading={syncing}
                className="text-xs font-bold border-amber-500/40 text-amber-500 hover:bg-amber-500/20 whitespace-nowrap"
              >
                Synchroniser
              </Button>
            </div>
          )}
          <h4 className="text-xs font-bold text-muted uppercase tracking-wider">
            Comptes Bancaires Connectés ({connections.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connections.map((c) => {
              const lastSync = c.last_synced_at ? new Date(c.last_synced_at) : null;
              const daysSinceSync = lastSync
                ? Math.floor((Date.now() - lastSync.getTime()) / (1000 * 60 * 60 * 24))
                : 0;
              // C10: Avertissement orange quand la synchro dépasse 7 jours
              const isStale = daysSinceSync > 7;

              return (
                <div
                  key={c.id}
                  className={cn(
                    "p-4 rounded-card border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                    isStale ? "border-amber-500/50 bg-amber-500/5 shadow-sm" : "border-border"
                  )}
                >
                  <div className="flex items-center space-x-3">
                    <div className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm",
                      isStale ? "bg-amber-500/15 text-warning" : "bg-primary/10 text-primary-text"
                    )}>
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm text-text">{c.bank_name}</p>
                        {isStale && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-xs font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Synchro &gt; 7j</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted mt-0.5">
                        Synchro : {c.last_synced_at ? formatDateShort(c.last_synced_at) : "À l'instant"}
                        {isStale && (
                          <span className="text-amber-500 font-semibold block sm:inline sm:ml-2">
                            (il y a {daysSinceSync} jours • actualisation requise)
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-border/40">
                    {!isStale ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-xs font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-400 border border-emerald-500/30">
                        Actif
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleTriggerSync}
                        loading={syncing}
                        className="text-xs font-bold border-amber-500/40 text-amber-500 hover:bg-amber-500/10 min-h-[36px]"
                      >
                        Actualiser
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDisconnect(c.id)}
                      className="text-xs text-muted hover:text-danger font-medium transition-colors px-2 py-1"
                    >
                      Déconnecter
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Unmatched Transactions Section */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-muted uppercase tracking-wider">
            Transactions à rapprocher ({unmatchedTransactions.length})
          </h4>
          {matchedTransactions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAutoMatched(!showAutoMatched)}
              className="text-xs text-primary hover:underline font-bold"
            >
              {showAutoMatched ? "Masquer les factures rapprochées" : `Voir les rapprochées (${matchedTransactions.length})`}
            </button>
          )}
        </div>

        {unmatchedTransactions.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted bg-surface-hover/20 rounded-card border border-border">
            Toutes vos transactions de virement ont été rapprochées !
          </div>
        ) : (
          <div className="space-y-2">
            {unmatchedTransactions.map((tx) => (
              <div
                key={tx.id}
                className="p-3.5 rounded-card border border-border bg-surface hover:bg-surface-hover/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-sm text-emerald-700 dark:text-emerald-400">
                      + {formatAmount(tx.amount)}
                    </span>
                    <span className="text-xs text-muted">
                      • {formatDateShort(tx.transaction_date)}
                    </span>
                  </div>
                  <p className="text-xs text-text font-medium truncate">{tx.label}</p>
                  {tx.counterparty_name && (
                    <p className="text-[11px] text-muted truncate">Émetteur : {tx.counterparty_name}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 whitespace-nowrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenManualMatch(tx)}
                    className="text-xs font-bold"
                  >
                    <Link2 className="w-3.5 h-3.5 mr-1" /> Rapprocher
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleIgnoreTx(tx.id)}
                    className="text-xs text-muted hover:text-text px-2 py-1 font-medium transition-colors"
                  >
                    Ignorer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auto-Matched History Section */}
      {showAutoMatched && matchedTransactions.length > 0 && (
        <div className="space-y-2 pt-4 border-t border-border">
          <h4 className="text-xs font-bold text-muted uppercase tracking-wider">
            Rapprochements Récents (7 Derniers Jours)
          </h4>
          <div className="space-y-2">
            {matchedTransactions.map((tx) => (
              <div
                key={tx.id}
                className="p-3 rounded-card border border-emerald-500/20 bg-emerald-500/5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                  <div>
                    <span className="font-bold text-text">
                      {tx.matched_invoice_number ? `Facture ${tx.matched_invoice_number}` : "Facture"}
                    </span>
                    <span className="text-muted ml-2">
                      ({formatAmount(tx.amount)} le {formatDateShort(tx.transaction_date)})
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleUndoMatch(tx.id)}
                  className="text-xs text-amber-800 dark:text-amber-400 hover:underline font-bold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Annuler
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Matching Modal */}
      <Modal
        open={matchModalOpen}
        onClose={() => setMatchModalOpen(false)}
        className="max-w-lg p-6 space-y-4"
      >
        <h3 className="text-lg font-extrabold text-text">
          Rapprocher la transaction
        </h3>

        {selectedTx && (
          <div className="p-3 rounded-card bg-surface-hover/50 border border-border text-xs space-y-1">
            <p className="font-extrabold text-emerald-700 dark:text-emerald-400 text-sm">
              + {formatAmount(selectedTx.amount)}
            </p>
            <p className="text-text font-medium">{selectedTx.label}</p>
            <p className="text-muted">Date : {formatDateShort(selectedTx.transaction_date)}</p>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-bold text-muted uppercase">
            Sélectionnez la facture correspondante :
          </label>

          {pendingInvoices.length === 0 ? (
            <p className="text-xs text-muted py-4">Aucune facture en attente disponible.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {pendingInvoices.map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => handleConfirmManualMatch(inv.id)}
                  className="p-3 rounded-card border border-border hover:border-primary bg-surface hover:bg-primary/5 cursor-pointer transition-all flex items-center justify-between"
                >
                  <div>
                    <p className="font-bold text-xs text-text">{inv.number}</p>
                    <p className="text-[11px] text-muted">Échéance : {formatDateShort(inv.due_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold text-xs text-text">{formatAmount(inv.total_ttc)}</p>
                    <span className="text-[10px] font-bold text-primary">Associer ➔</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature="paymentLinks"
      />
    </Card>
  );
}
