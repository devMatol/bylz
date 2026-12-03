import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import { PageContainer } from "../components/layout/PageContainer";
import { Skeleton } from "../components/ui/Skeleton";
import { supabase } from "../lib/supabase";
import { isPurchaseInvoice } from "../lib/api";
import { LivreRecettesSection } from "../components/fiscal/LivreRecettesSection";
import { UpgradeModal } from "../components/shared/UpgradeModal";
import type { Payment } from "../types/database";

export function LivreRecettesPage() {
  const { company, profile } = useAuth();
  const { toast } = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!company) return;
    setLoading(true);
    try {
      // 1. Fetch invoices (sans dépendre d'une colonne non migrée via '*')
      const { data: invoices, error } = await supabase
        .from("invoices")
        .select("*, clients(name)")
        .eq("company_id", company.id);
      
      if (error) throw error;

      const eligibleInvoices = invoices || [];
      // Les factures d'achat (type='purchase' ou pa_status='received') ne doivent JAMAIS intégrer le livre des recettes
      const salesInvoices = eligibleInvoices.filter((i: any) => !isPurchaseInvoice(i));
      const salesInvoiceIds = salesInvoices.map((i: any) => i.id);
      
      let pmtList: Payment[] = [];
      if (salesInvoiceIds.length > 0) {
        const { data: pmt, error: pErr } = await supabase
          .from("payments")
          .select("*, invoices:invoices(number, type, pa_status, clients(name))")
          .in("invoice_id", salesInvoiceIds);
        if (pErr) throw pErr;
        pmtList = ((pmt || []) as any[]).filter((p) => !isPurchaseInvoice(p.invoices || {}));
      }

      const purchaseList = eligibleInvoices
        .filter((i: any) => isPurchaseInvoice(i))
        .map((i: any) => ({
          ...i,
          client_name: i.supplier_name || i.clients?.name || "Fournisseur",
        }));

      setPayments(pmtList);
      setPurchases(purchaseList);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Erreur de chargement du livre des recettes",
        "danger"
      );
    } finally {
      setLoading(false);
    }
  }, [company, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!company) return null;

  return (
    <PageContainer
      title="Livre des recettes & Achats"
      subtitle="Vos journaux comptables obligatoires et préparation fiscale"
    >
      {loading ? (
        <Skeleton height="20rem" />
      ) : (
        <LivreRecettesSection
          activityType={company.activity_type}
          payments={payments}
          purchases={purchases}
          year={new Date().getFullYear()}
          isPro={profile?.plan === "pro"}
          onUpgradeClick={() => setUpgradeModalOpen(true)}
        />
      )}

      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature="paymentLinks" // links to Pro features
      />
    </PageContainer>
  );
}

export default LivreRecettesPage;
