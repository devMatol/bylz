import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Inbox,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../ui/Toast";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import {
  FACTPULSE_STATUS_META,
  formatPlatformLabel,
  getFactPulseStatusBadgeClass,
  getFactPulseStepStates,
} from "../../lib/factpulseStatus";

interface DirectoryCheckInfo {
  checked: boolean;
  active: boolean;
  status: string | null;
  platformType: string | null;
  platformLabel: string | null;
  addressingIdentifier: string | null;
  routingIdentifier: string | null;
  routingCodeName: string | null;
}

export function FactPulseReceptionSection() {
  const { company, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [otherPaOpen, setOtherPaOpen] = useState(false);
  const [directoryInfo, setDirectoryInfo] = useState<DirectoryCheckInfo | null>(null);

  const { status, step1Done, step2Done, step3Done } = getFactPulseStepStates(company);
  const meta = FACTPULSE_STATUS_META[status];
  const hasSiren = Boolean(company?.siren && company.siren.replace(/\D+/g, "").length === 9);

  const invokeOnboarding = useCallback(
    async (action: "create_client" | "get_connect_url" | "refresh_status", extra?: Record<string, unknown>) => {
      if (!company?.id) return null;
      const { data, error } = await supabase.functions.invoke("factpulse-onboarding", {
        body: {
          action,
          company_id: company.id,
          ...extra,
        },
      });
      if (error) {
        throw new Error(error.message || "Erreur lors de l'appel FactPulse.");
      }
      if (data && data.success === false) {
        throw new Error(data.error || "Action FactPulse impossible pour le moment.");
      }
      return data as {
        success: boolean;
        reused?: boolean;
        authorize_url?: string;
        directory?: DirectoryCheckInfo;
      };
    },
    [company?.id]
  );

  const handleRefreshStatus = useCallback(
    async (silent = false) => {
      if (!company?.id) return;
      setBusyAction("refresh_status");
      try {
        const res = await invokeOnboarding("refresh_status");
        if (res?.directory) {
          setDirectoryInfo(res.directory);
        }
        await refreshProfile();
        if (!silent) {
          if (res?.directory?.active) {
            toast("Inscription annuaire vérifiée et active.", "success");
          } else {
            toast("Statut de raccordement mis à jour.", "info");
          }
        }
      } catch (err: unknown) {
        if (!silent) {
          toast(
            err instanceof Error ? err.message : "Impossible de vérifier le statut FactPulse.",
            "danger"
          );
        }
      } finally {
        setBusyAction(null);
      }
    },
    [company?.id, invokeOnboarding, refreshProfile, toast]
  );

  // Retour automatique après OAuth SuperPDP (?superpdp_connected=true|false)
  useEffect(() => {
    const spConnected = searchParams.get("superpdp_connected");
    const spError = searchParams.get("superpdp_error");
    if (!spConnected || !company?.id) return;

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("superpdp_connected");
    nextParams.delete("superpdp_error");
    setSearchParams(nextParams, { replace: true });

    if (spConnected === "true") {
      toast("Connexion SuperPDP enregistrée. Vérification du statut et de l'annuaire...", "success");
      void handleRefreshStatus(true);
    } else {
      toast(
        spError
          ? `Connexion SuperPDP non finalisée (${spError}).`
          : "Connexion SuperPDP annulée ou interrompue.",
        "warning"
      );
      void handleRefreshStatus(true);
    }
  }, [company?.id, handleRefreshStatus, searchParams, setSearchParams, toast]);

  const handleCreateClient = async () => {
    setBusyAction("create_client");
    try {
      const res = await invokeOnboarding("create_client");
      await refreshProfile();
      toast(
        res?.reused
          ? "Votre espace de réception FactPulse est déjà prêt."
          : "Espace de réception créé avec succès via notre partenaire FactPulse.",
        "success"
      );
    } catch (err: unknown) {
      toast(
        err instanceof Error ? err.message : "Erreur lors de la création de l'espace de réception.",
        "danger"
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectSuperPdp = async () => {
    setBusyAction("get_connect_url");
    try {
      const returnUrl = `${window.location.origin}/settings?tab=compliance`;
      const res = await invokeOnboarding("get_connect_url", {
        return_url: returnUrl,
        mode_sandbox: false,
      });
      if (!res?.authorize_url) {
        throw new Error("URL de connexion SuperPDP non retournée.");
      }
      window.location.assign(res.authorize_url);
    } catch (err: unknown) {
      toast(
        err instanceof Error ? err.message : "Impossible d'ouvrir le lien de connexion SuperPDP.",
        "danger"
      );
      setBusyAction(null);
    }
  };

  const formattedCheckedAt = company?.factpulse_last_checked_at
    ? new Date(company.factpulse_last_checked_at).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <Card id="reception-factures" className="p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-lg font-black text-text tracking-tight flex items-center gap-2">
              <Inbox className="w-5 h-5 text-primary" />
              <span>Recevoir mes factures électroniques</span>
            </h3>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getFactPulseStatusBadgeClass(status)}`}
            >
              {meta.label}
            </span>
          </div>
          <p className="text-xs text-muted max-w-2xl leading-relaxed">
            Recevez automatiquement vos factures fournisseurs Factur-X et consultez-les dans l'onglet Factures reçues, via notre partenaire FactPulse et votre plateforme agréée. Disponible sur tous les plans (Starter, Solo et Pro).
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busyAction !== null || !company?.id}
          onClick={() => void handleRefreshStatus(false)}
          className="text-xs font-semibold flex-shrink-0"
        >
          {busyAction === "refresh_status" ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
          )}
          Actualiser
        </Button>
      </div>

      {!hasSiren && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
          <span>
            Renseignez d'abord votre SIRET dans l'onglet Entreprise & SIRET pour pouvoir vérifier votre ligne de réception dans l'annuaire officiel (étape 3).
          </span>
        </div>
      )}

      {status === "error" && company?.factpulse_last_error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Dernier incident signalé : </span>
            <span>{company.factpulse_last_error}</span>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {/* Étape 1 */}
        <div className="p-4 rounded-xl border border-border bg-surface/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-primary/10 text-primary">
                Étape 1
              </span>
              <h4 className="text-sm font-bold text-text">Créer mon espace de réception</h4>
              {step1Done ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Terminé
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-muted">À faire</span>
              )}
            </div>
            <p className="text-xs text-muted">
              Ouvre un espace technique isolé au nom et au SIRET de votre entreprise auprès de notre partenaire FactPulse.
            </p>
          </div>

          <Button
            type="button"
            variant={step1Done ? "outline" : "primary"}
            size="sm"
            disabled={busyAction !== null || !company?.id}
            onClick={() => void handleCreateClient()}
            className="whitespace-nowrap flex-shrink-0"
          >
            {busyAction === "create_client" ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : null}
            {step1Done ? "Espace prêt" : "Créer mon espace de réception"}
          </Button>
        </div>

        {/* Étape 2 */}
        <div className="p-4 rounded-xl border border-border bg-surface/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-primary/10 text-primary">
                  Étape 2
                </span>
                <h4 className="text-sm font-bold text-text">Connecter ma plateforme agréée</h4>
                {step2Done ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Connectée ({formatPlatformLabel(company?.factpulse_platform)})
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-muted">À faire</span>
                )}
              </div>
              <p className="text-xs text-muted">
                Autorisez votre compte SuperPDP (offre gratuite jusqu'à 1 000 factures par mois) pour acheminer vos flux via notre partenaire FactPulse et votre plateforme agréée.{" "}
                <a
                  href="https://www.superpdp.tech"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  Créer un compte SuperPDP
                  <ExternalLink className="w-3 h-3" />
                </a>
              </p>
            </div>

            <Button
              type="button"
              variant={step2Done ? "outline" : "primary"}
              size="sm"
              disabled={busyAction !== null || !step1Done}
              onClick={() => void handleConnectSuperPdp()}
              className="whitespace-nowrap flex-shrink-0"
            >
              {busyAction === "get_connect_url" ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : null}
              {step2Done ? "Reconnecter SuperPDP" : "Connecter SuperPDP"}
            </Button>
          </div>

          <div className="pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setOtherPaOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-text transition-colors"
            >
              {otherPaOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              J'utilise une autre plateforme agréée
            </button>

            {otherPaOpen && (
              <div className="mt-2.5 p-3 rounded-lg bg-surface border border-border text-xs text-muted space-y-1.5">
                <p>
                  Notre partenaire FactPulse prend en charge toute plateforme agréée conforme à la norme AFNOR XP Z12-013 via une configuration manuelle par identifiants OAuth2.
                </p>
                <p>
                  Pour raccorder une autre plateforme agréée que SuperPDP, munissez-vous de vos identifiants API AFNOR fournis par votre plateforme (URL du service de flux, URL de jeton OAuth2, client_id et secret) et contactez le support Bylz afin d'associer ces accès à votre espace.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Étape 3 */}
        <div className="p-4 rounded-xl border border-border bg-surface/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-primary/10 text-primary">
                  Étape 3
                </span>
                <h4 className="text-sm font-bold text-text">Vérifier mon inscription à l'annuaire</h4>
                {step3Done ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ligne active
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-muted">
                    {step2Done ? "À vérifier" : "En attente de l'étape 2"}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted">
                Contrôle si votre SIREN dispose bien d'une ligne de réception active dans l'annuaire officiel PPF et vers quelle plateforme elle est routée.
              </p>
            </div>

            <Button
              type="button"
              variant={step3Done ? "outline" : "primary"}
              size="sm"
              disabled={busyAction !== null || !step2Done || !hasSiren}
              onClick={() => void handleRefreshStatus(false)}
              className="whitespace-nowrap flex-shrink-0"
            >
              {busyAction === "refresh_status" ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : null}
              Vérifier
            </Button>
          </div>

          {directoryInfo?.checked && (
            <div className="p-3 rounded-lg bg-surface border border-border text-xs space-y-1">
              {directoryInfo.active ? (
                <>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400">
                    Ligne de réception active dans l'annuaire pour le SIREN {company?.siren}.
                  </div>
                  <div className="text-muted">
                    Plateforme détectée :{" "}
                    <strong className="text-text">
                      {directoryInfo.routingCodeName ||
                        directoryInfo.platformLabel ||
                        formatPlatformLabel(company?.factpulse_platform)}
                    </strong>
                    {directoryInfo.addressingIdentifier
                      ? ` (identifiant d'adressage : ${directoryInfo.addressingIdentifier})`
                      : ""}
                  </div>
                </>
              ) : (
                <div className="text-muted">
                  Aucune ligne de réception active détectée pour le SIREN {company?.siren}. L'ouverture et l'activation de votre ligne dans l'annuaire se font directement depuis l'espace de votre plateforme agréée (SuperPDP ou autre plateforme choisie).
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {formattedCheckedAt && (
        <div className="text-[11px] text-muted pt-1">
          Dernière vérification effectuée le {formattedCheckedAt}.
        </div>
      )}
    </Card>
  );
}
