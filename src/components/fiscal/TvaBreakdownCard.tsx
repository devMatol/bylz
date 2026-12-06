import { Receipt, ArrowUpRight, ArrowDownLeft, Calculator } from "lucide-react";
import { formatAmount } from "../../lib/utils";

interface TvaBreakdownCardProps {
  tvaCollected: number;
  tvaDeductible: number;
  tvaNetToPay: number;
  isAssujetti: boolean;
}

export function TvaBreakdownCard({
  tvaCollected,
  tvaDeductible,
  tvaNetToPay,
  isAssujetti,
}: TvaBreakdownCardProps) {
  return (
    <div className="rounded-2xl border border-border bg-surface/90 p-6 backdrop-blur-md space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-text flex items-center gap-2">
            <Calculator className="w-5 h-5 text-primary" />
            <span>Synthèse & Prévisionnel de TVA</span>
          </h3>
          <p className="text-xs text-muted mt-0.5">
            {isAssujetti
              ? "Calcul en temps réel de votre TVA collectée vs déductible"
              : "Franchise en base de TVA active (art. 293 B du CGI)"}
          </p>
        </div>

        <span
          className={`text-xs font-extrabold px-3 py-1 rounded-pill border w-fit ${
            isAssujetti
              ? "bg-primary/10 text-primary-text border-primary/20"
              : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-400 border-emerald-500/30"
          }`}
        >
          {isAssujetti ? "Assujetti à la TVA (régime réel / simplifié)" : "Franchise de TVA active"}
        </span>
      </div>

      {!isAssujetti ? (
        <div className="p-6 rounded-xl bg-surface-muted border border-border text-center space-y-2">
          <p className="text-sm font-bold text-text">
            Vous n'êtes pas redevable de la TVA (franchise en base)
          </p>
          <p className="text-xs text-muted max-w-xl mx-auto leading-relaxed">
            Conformément à l'article 293 B du Code général des impôts, vous bénéficiez de la franchise en base : aucune TVA n'est facturée à vos clients (TVA collectée = 0 €) et la TVA sur vos achats professionnels n'est pas déductible (TVA déductible = 0 €).
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* TVA Collectée */}
          <div className="p-4 rounded-xl bg-surface-muted border border-border space-y-2">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="flex items-center gap-1 font-medium">
                <ArrowUpRight className="w-4 h-4 text-success" />
                TVA collectée (factures clients)
              </span>
            </div>
            <p className="text-2xl font-bold text-success tabular-nums">
              {formatAmount(tvaCollected)}
            </p>
            <p className="text-xs text-muted">TVA facturée à vos clients</p>
          </div>

          {/* TVA Déductible */}
          <div className="p-4 rounded-xl bg-surface-muted border border-border space-y-2">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="flex items-center gap-1 font-medium">
                <ArrowDownLeft className="w-4 h-4 text-info" />
                TVA déductible (achats pros)
              </span>
            </div>
            <p className="text-2xl font-bold text-info tabular-nums">
              {formatAmount(tvaDeductible)}
            </p>
            <p className="text-xs text-muted">TVA récupérable sur vos dépenses</p>
          </div>

          {/* Solde à Reverser */}
          <div className="p-4 rounded-xl bg-surface-muted border border-primary/30 space-y-2 relative overflow-hidden">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="flex items-center gap-1 font-bold text-text">
                <Receipt className="w-4 h-4 text-primary-text" />
                Solde net de TVA à reverser
              </span>
            </div>
            <p className="text-2xl font-bold text-primary-text tabular-nums">
              {formatAmount(tvaNetToPay)}
            </p>
            <p className="text-xs text-muted">Estimation pour la prochaine déclaration CA3 / CA12</p>
          </div>
        </div>
      )}
    </div>
  );
}
