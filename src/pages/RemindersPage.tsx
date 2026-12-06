import { SEO } from "../components/seo/SEO";
import { PageContainer } from "../components/layout/PageContainer";
import { AutoRemindersSection } from "../components/settings/AutoRemindersSection";

export function RemindersPage() {
  return (
    <PageContainer
      title="Relances automatiques et paiements"
      subtitle="Configurez les règles de relance automatique (J+7, J+14, J+30) et les notifications de paiement"
    >
      <SEO title="Relances automatiques et paiements | Bylz" canonical="/reminders" />
      <div className="space-y-6">
        <AutoRemindersSection />
      </div>
    </PageContainer>
  );
}
