import { useState, useEffect, useRef, useCallback, type FormEvent } from "react";
import { Building2, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { OnboardingLayout } from "./OnboardingLayout";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Skeleton } from "../ui/Skeleton";
import { Badge } from "../ui/Badge";
import { cn } from "../../lib/utils";
import { supabase } from "../../lib/supabase";
import {
  deduceActivityFromNaf,
  deduceStructureFromJuridique,
  type OnboardingData,
} from "../../lib/onboarding";
import {
  lookupCompanyBySiretOrSiren,
  type SiretLookupResult,
} from "../../lib/siretLookup";
import {
  getDefaultUrssafOption,
  isSocietyStructure,
  type UrssafFrequencyOption,
} from "../../lib/urssafChoice";
import type { ActivityType, CompanyStructure, VatRegime } from "../../types/database";

interface Step1CompanyProps {
  data: OnboardingData;
  update: (patch: Partial<OnboardingData>) => void;
  onNext: () => void;
}

function formatSiret(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 14);
  if (digits.length === 14) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, "$1 $2 $3 $4");
  }
  if (digits.length === 9) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3");
  }
  return digits;
}

function siretDigits(formatted: string): string {
  return formatted.replace(/\D/g, "");
}

export function Step1Company({ data, update, onNext }: Step1CompanyProps) {
  const [siretInput, setSiretInput] = useState(data.siret ? formatSiret(data.siret) : "");
  const [status, setStatus] = useState<"idle" | "loading" | "found" | "error" | "inactive">("idle");
  const [result, setResult] = useState<SiretLookupResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualName, setManualName] = useState(data.legalName);
  const [manualAddress, setManualAddress] = useState(data.address);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeQueryRef = useRef<string>("");
  const siretRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    siretRef.current?.focus();
  }, []);

  const lookupSiret = useCallback(async (queryDigits: string) => {
    activeQueryRef.current = queryDigits;
    try {
      const json = await lookupCompanyBySiretOrSiren(queryDigits, async (siret14) => {
        const { data: edgeJson, error } = await supabase.functions.invoke<Partial<SiretLookupResult>>(
          "siret-lookup",
          { body: { siret: siret14 } }
        );
        if (error || !edgeJson) return null;
        return edgeJson;
      });

      if (activeQueryRef.current !== queryDigits) return;

      if (!json) {
        throw new Error("Entreprise ou SIRET introuvable dans le registre officiel.");
      }

      if (json.legal_name === "[NON-DIFFUSIBLE]") {
        setStatus("error");
        setErrorMsg("Cette entreprise est non-diffusable dans le registre public. Utilisez la saisie manuelle.");
        return;
      }

      const resolvedSiret = json.siret || (queryDigits.length === 14 ? queryDigits : "");
      const autoActivity = deduceActivityFromNaf(json.naf_code || "");
      const autoStructure = deduceStructureFromJuridique(json.categorie_juridique || "");
      const autoUrssaf = getDefaultUrssafOption(autoStructure);

      setResult(json);
      update({
        siret: resolvedSiret,
        legalName: json.legal_name,
        address: json.address,
        nafCode: json.naf_code,
        nafLabel: json.naf_label,
        active: json.active,
        activityType: autoActivity,
        structure: autoStructure,
        urssafFrequency: autoUrssaf,
      });
      setStatus(json.active ? "found" : "inactive");
    } catch (err) {
      if (activeQueryRef.current !== queryDigits) return;
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "SIRET introuvable, vérifiez votre numéro ou saisissez manuellement."
      );
    }
  }, [update]);

  useEffect(() => {
    const digits = siretDigits(siretInput);
    if (lookupTimer.current) clearTimeout(lookupTimer.current);

    if (digits.length === 9 || digits.length === 14) {
      setStatus("loading");
      setErrorMsg(null);
      const delayMs = digits.length === 14 ? 250 : 450;
      lookupTimer.current = setTimeout(() => {
        void lookupSiret(digits);
      }, delayMs);
    } else {
      activeQueryRef.current = "";
      setStatus("idle");
      setResult(null);
      setErrorMsg(null);
    }
    return () => {
      if (lookupTimer.current) clearTimeout(lookupTimer.current);
    };
  }, [siretInput, lookupSiret]);

  function handleSelectActiveSiege() {
    if (!result?.active_siege) return;
    setSiretInput(formatSiret(result.active_siege.siret));
  }

  function handleStructureChange(nextStructure: CompanyStructure) {
    const nextUrssaf: UrssafFrequencyOption = isSocietyStructure(nextStructure)
      ? "not_concerned"
      : data.urssafFrequency === "not_concerned"
        ? "monthly"
        : data.urssafFrequency;
    update({
      structure: nextStructure,
      urssafFrequency: nextUrssaf,
    });
  }

  const typedDigits = siretDigits(siretInput);
  const resolvedManualSiret =
    typedDigits.length === 14
      ? typedDigits
      : data.siret.replace(/\D/g, "").length === 14
        ? data.siret.replace(/\D/g, "")
        : "";

  const canContinue =
    ((status === "found" || status === "inactive") && data.siret.replace(/\D/g, "").length === 14) ||
    (manualMode &&
      Boolean(manualName.trim()) &&
      Boolean(manualAddress.trim()) &&
      resolvedManualSiret.length === 14);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (manualMode) {
      update({
        siret: resolvedManualSiret,
        legalName: manualName.trim(),
        address: manualAddress.trim(),
      });
    }
    onNext();
  }

  return (
    <OnboardingLayout step={1}>
      <div className="text-center mb-6 mt-2">
        <h2 className="text-xl font-bold text-text mb-1">Votre entreprise</h2>
        <p className="text-sm text-muted">Saisissez votre SIRET ou votre SIREN, on s'occupe du reste.</p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <Input
            ref={siretRef}
            label="SIRET (14 chiffres) ou SIREN (9 chiffres)"
            placeholder="849 578 943 00029 ou 849 578 943"
            value={siretInput}
            onChange={(e) => setSiretInput(formatSiret(e.target.value))}
            inputMode="numeric"
            required
          />
          {typedDigits.length > 0 && typedDigits.length !== 9 && typedDigits.length !== 14 && (
            <p className="text-xs text-muted mt-1.5">
              Saisissez 9 chiffres (SIREN) ou 14 chiffres (SIRET) pour lancer la recherche.
            </p>
          )}
        </div>

        {status === "loading" && (
          <div className="border border-border rounded-card p-4 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="w-4 h-4 animate-spin" />
              Recherche dans le registre SIRENE…
            </div>
            <Skeleton height="1rem" width="70%" />
            <Skeleton height="1rem" width="50%" />
          </div>
        )}

        {(status === "found" || status === "inactive") && result && (
          <div
            className={cn(
              "border rounded-card p-4 transition-all duration-200",
              status === "found"
                ? "border-primary/40 bylz-glow-primary bg-primary/5"
                : "border-warning/40 bg-warning/5"
            )}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-card bg-primary/15 flex items-center justify-center flex-shrink-0">
                <Building2 className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <p className="font-bold text-text truncate">{result.legal_name}</p>
                  {status === "found" && (
                    <Badge variant="success">
                      <CheckCircle2 className="w-3 h-3" />
                      IDENTITÉ VÉRIFIÉE ✓
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted">{result.address}</p>
                {result.siret && (
                  <p className="text-xs text-muted mt-1">
                    SIRET retenu : <span className="font-semibold text-text">{formatSiret(result.siret)}</span>
                  </p>
                )}
                {result.naf_code && (
                  <p className="text-xs text-muted mt-0.5">
                    {result.naf_label ? `${result.naf_label} ` : ""}(NAF {result.naf_code})
                  </p>
                )}
                {status === "inactive" && (
                  <div className="mt-2.5 space-y-2 rounded-lg bg-warning/10 border border-warning/30 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                    <p className="flex items-start gap-1.5 font-medium">
                      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-warning" />
                      <span>
                        {result.legal_unit_active && result.active_siege
                          ? `Cet établissement est signalé fermé, mais l'entreprise ${result.legal_name} est active (siège actif disponible).`
                          : "Cet établissement est signalé fermé dans le registre SIRENE. Vous pouvez néanmoins continuer avec ces informations."}
                      </span>
                    </p>
                    {result.active_siege && (
                      <button
                        type="button"
                        onClick={handleSelectActiveSiege}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface border border-border text-xs font-semibold text-primary hover:bg-surface-hover transition-colors"
                      >
                        Utiliser le siège actif ({formatSiret(result.active_siege.siret)})
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs text-muted mt-3">
              Vos informations sont récupérées automatiquement depuis le registre officiel SIRENE (INSEE).
            </p>
          </div>
        )}

        {status === "error" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-danger bg-danger/10 border border-danger/20 rounded px-3 py-2">
              {errorMsg || "SIRET introuvable."}
            </p>
            {!manualMode && (
              <button
                type="button"
                onClick={() => setManualMode(true)}
                className="text-sm text-primary font-semibold hover:underline self-start"
              >
                Saisir manuellement
              </button>
            )}
          </div>
        )}

        {manualMode && (
          <div className="flex flex-col gap-3">
            <Input
              label="Raison sociale"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              required
              autoFocus
            />
            <Input
              label="Adresse"
              value={manualAddress}
              onChange={(e) => setManualAddress(e.target.value)}
              required
            />
            {resolvedManualSiret.length !== 14 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Renseignez les 14 chiffres du SIRET ci-dessus pour finaliser la création du compte.
              </p>
            )}
          </div>
        )}

        <div className="border-t border-border/60 my-4 pt-4 space-y-4">
          <p className="text-xs font-bold text-muted uppercase tracking-wider mb-2">
            Configuration de votre activité
          </p>

          <Select
            label="Forme juridique de l'entreprise"
            value={data.structure}
            onChange={(e) => handleStructureChange(e.target.value as CompanyStructure)}
          >
            <option value="micro">Micro-entreprise (Auto-entrepreneur)</option>
            <option value="sasu">SASU (Société par Actions Simplifiée Unipersonnelle)</option>
            <option value="sas">SAS / SA (Société par Actions)</option>
            <option value="eurl">EURL (Entreprise Unipersonnelle à Responsabilité Limitée)</option>
            <option value="sarl">SARL (Société à Responsabilité Limitée)</option>
          </Select>

          <Select
            label="Nature de l'activité"
            value={data.activityType || "freelance_bnc"}
            onChange={(e) => update({ activityType: e.target.value as ActivityType })}
          >
            <option value="freelance_bnc">Profession libérale / Freelance (BNC)</option>
            <option value="artisan_bic">Artisan / Prestation de services (BIC)</option>
            <option value="commerce">Achat / Vente de marchandises (BIC)</option>
            <option value="liberal">Autre profession libérale réglementée</option>
          </Select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Régime de TVA"
              value={data.vatRegime}
              onChange={(e) => update({ vatRegime: e.target.value as VatRegime })}
            >
              <option value="franchise">Non assujetti (Franchise)</option>
              <option value="vat">Assujetti (TVA applicable)</option>
            </Select>

            <Select
              label="Déclaration URSSAF"
              value={data.urssafFrequency}
              onChange={(e) => update({ urssafFrequency: e.target.value as UrssafFrequencyOption })}
            >
              <option value="not_concerned">Non concerné (société)</option>
              <option value="monthly">Mensuelle</option>
              <option value="quarterly">Trimestrielle</option>
            </Select>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          className="w-full animate-pulse-glow"
          disabled={!canContinue}
        >
          Confirmer et terminer
        </Button>
      </form>
    </OnboardingLayout>
  );
}
