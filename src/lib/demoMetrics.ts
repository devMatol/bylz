import { calculateCotisations } from "./fiscal/cotisations.ts";
import { VAT_THRESHOLDS_2026, URSSAF_RATES_2026 } from "./constants.ts";

export interface DemoMonthCa {
  month: string;
  ca: number;
  current: boolean;
  year: number;
}

export interface DemoDashboardMetrics {
  activityType: "bnc_ssi";
  caEncaisse: number;
  cotisationsUrssaf: number;
  urssafRatePercent: number;
  urssafRateLabel: string;
  beneficeFiscal: number;
  abattementPercent: number;
  netEstime: number;
  monthlyCa: DemoMonthCa[];
  cumulativeAnnualCa: number;
  vatThreshold: number;
  vatRemaining: number;
  vatGaugePct: number;
  currentMonthLabel: string;
  currentYear: number;
  urssafDueDateLabel: string;
  averageMonthlyCa: number;
  bestMonthCa: number;
  bestMonthLabel: string;
}

/**
 * Moteur de calcul unifié pour les métriques du tableau de bord de démonstration (/essai).
 * Utilise rigoureusement le même moteur de cotisations (calculateCotisations)
 * et les mêmes seuils légaux 2026 (VAT_THRESHOLDS_2026) que l'application de production.
 */
export function getDemoDashboardMetrics(now: Date = new Date()): DemoDashboardMetrics {
  const activityType = "bnc_ssi";
  const caEncaisse = 4250;
  const cotiCalc = calculateCotisations(caEncaisse, activityType);

  const amounts = [1800, 2400, 2900, 3400, 4250];
  const monthlyCa: DemoMonthCa[] = [];

  for (let i = 4; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const shortName = d.toLocaleDateString("fr-FR", { month: "short" });
    const formattedShort = shortName.charAt(0).toUpperCase() + shortName.slice(1);
    monthlyCa.push({
      month: formattedShort,
      ca: amounts[4 - i],
      current: i === 0,
      year: d.getFullYear(),
    });
  }

  // Chiffre d'affaires cumulé annuel (les seuils de TVA sont annuels)
  const cumulativeAnnualCa = monthlyCa.reduce((acc, m) => acc + m.ca, 0);
  const vatThreshold = VAT_THRESHOLDS_2026.services.base; // 37 500 €
  const vatRemaining = Math.max(0, vatThreshold - cumulativeAnnualCa);
  const vatGaugePct = Math.min(100, Math.round((cumulativeAnnualCa / vatThreshold) * 1000) / 10);

  // Mois en cours en français (ex: "Novembre")
  const currentMonthName = now.toLocaleDateString("fr-FR", { month: "long" });
  const currentMonthLabel = currentMonthName.charAt(0).toUpperCase() + currentMonthName.slice(1);

  // Date limite URSSAF : dernier jour du mois suivant la période
  const nextMonthEnd = new Date(now.getFullYear(), now.getMonth() + 2, 0);
  const urssafDueDateLabel = nextMonthEnd.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const averageMonthlyCa = Math.round(cumulativeAnnualCa / monthlyCa.length);

  return {
    activityType,
    caEncaisse,
    cotisationsUrssaf: cotiCalc.cotisations, // 4250 * 0.256 = 1088.00 €
    urssafRatePercent: cotiCalc.ratePercent, // 25.6 %
    urssafRateLabel: cotiCalc.labelPercent, // "25,6%"
    beneficeFiscal: cotiCalc.beneficeFiscal, // 2805.00 €
    abattementPercent: cotiCalc.abattementPercent, // 34 %
    netEstime: cotiCalc.netEstime, // 3162.00 €
    monthlyCa,
    cumulativeAnnualCa, // 14 750 €
    vatThreshold, // 37 500 €
    vatRemaining, // 22 750 €
    vatGaugePct, // 39.3 %
    currentMonthLabel,
    currentYear: now.getFullYear(),
    urssafDueDateLabel,
    averageMonthlyCa, // 2950 €
    bestMonthCa: 4250,
    bestMonthLabel: `${currentMonthLabel} : 4 250,00 €`,
  };
}
