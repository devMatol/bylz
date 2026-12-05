import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ToastProvider } from "./components/ui/Toast";
import { AuthProvider } from "./contexts/AuthContext";
import { ImpersonationProvider } from "./contexts/ImpersonationContext";
import { MarketingLayout } from "./components/layout/MarketingLayout";
import { CookieConsentBanner } from "./components/shared/CookieConsentBanner";
import { ScrollManager } from "./components/shared/ScrollManager";

// Lazy-loaded App Shells, Guards & Global Helpers (not needed on marketing vitrine /)
const AppShell = lazy(() =>
  import("./components/layout/AppShell").then((m) => ({ default: m.AppShell }))
);
const ProtectedRoute = lazy(() =>
  import("./components/auth/ProtectedRoute").then((m) => ({ default: m.ProtectedRoute }))
);
const PublicOnlyRoute = lazy(() =>
  import("./components/auth/PublicOnlyRoute").then((m) => ({ default: m.PublicOnlyRoute }))
);
const OnboardingRoute = lazy(() =>
  import("./components/auth/OnboardingRoute").then((m) => ({ default: m.OnboardingRoute }))
);
const AdminRoute = lazy(() =>
  import("./components/auth/AdminRoute").then((m) => ({ default: m.AdminRoute }))
);
const AdminLayout = lazy(() =>
  import("./components/admin/AdminLayout").then((m) => ({ default: m.AdminLayout }))
);
const ImpersonationBanner = lazy(() =>
  import("./components/admin/ImpersonationBanner").then((m) => ({ default: m.ImpersonationBanner }))
);
const PwaInstallBanner = lazy(() =>
  import("./components/pwa/PwaInstallBanner").then((m) => ({ default: m.PwaInstallBanner }))
);

// Lazy-loaded Auth & Onboarding pages
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import("./pages/SignupPage").then((m) => ({ default: m.SignupPage }))
);
const ForgotPasswordPage = lazy(() =>
  import("./pages/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import("./pages/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage }))
);
const OnboardingPage = lazy(() =>
  import("./pages/OnboardingPage").then((m) => ({ default: m.OnboardingPage }))
);
const GuestEditorPage = lazy(() =>
  import("./pages/GuestEditorPage").then((m) => ({ default: m.GuestEditorPage }))
);

// Lazy-loaded App pages
const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const QuotesPage = lazy(() =>
  import("./pages/QuotesPage").then((m) => ({ default: m.QuotesPage }))
);
const QuoteNewPage = lazy(() =>
  import("./pages/QuoteNewPage").then((m) => ({ default: m.QuoteNewPage }))
);
const QuoteDetailPage = lazy(() =>
  import("./pages/QuoteDetailPage").then((m) => ({ default: m.QuoteDetailPage }))
);
const InvoicesPage = lazy(() =>
  import("./pages/InvoicesPage").then((m) => ({ default: m.InvoicesPage }))
);
const InvoiceNewPage = lazy(() =>
  import("./pages/InvoiceNewPage").then((m) => ({ default: m.InvoiceNewPage }))
);
const InvoiceDetailPage = lazy(() =>
  import("./pages/InvoiceDetailPage").then((m) => ({ default: m.InvoiceDetailPage }))
);
const ClientsPage = lazy(() =>
  import("./pages/ClientsPage").then((m) => ({ default: m.ClientsPage }))
);
const ClientDetailPage = lazy(() =>
  import("./pages/ClientDetailPage").then((m) => ({ default: m.ClientDetailPage }))
);
const CatalogPage = lazy(() =>
  import("./pages/CatalogPage").then((m) => ({ default: m.CatalogPage }))
);
const UrssafPage = lazy(() =>
  import("./pages/UrssafPage").then((m) => ({ default: m.UrssafPage }))
);
const LivreRecettesPage = lazy(() =>
  import("./pages/LivreRecettesPage").then((m) => ({ default: m.LivreRecettesPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const AssistantPage = lazy(() =>
  import("./pages/AssistantPage").then((m) => ({ default: m.AssistantPage }))
);
const BankPage = lazy(() =>
  import("./pages/BankPage").then((m) => ({ default: m.BankPage }))
);
const RemindersPage = lazy(() =>
  import("./pages/RemindersPage").then((m) => ({ default: m.RemindersPage }))
);
const PublicDocumentPage = lazy(() =>
  import("./pages/PublicDocumentPage").then((m) => ({ default: m.PublicDocumentPage }))
);

// Code-split marketing & tools bundle from main app
const LandingPage = lazy(() =>
  import("./pages/LandingPage").then((m) => ({ default: m.LandingPage }))
);
const PricingPage = lazy(() =>
  import("./pages/PricingPage").then((m) => ({ default: m.PricingPage }))
);
const FeaturesPage = lazy(() =>
  import("./pages/FeaturesPage").then((m) => ({ default: m.FeaturesPage }))
);
const BlogListPage = lazy(() =>
  import("./pages/BlogListPage").then((m) => ({ default: m.BlogListPage }))
);
const BlogPostPage = lazy(() =>
  import("./pages/BlogPostPage").then((m) => ({ default: m.BlogPostPage }))
);
const ContactPage = lazy(() =>
  import("./pages/ContactPage").then((m) => ({ default: m.ContactPage }))
);
const MentionsLegalesPage = lazy(() =>
  import("./pages/MentionsLegalesPage").then((m) => ({ default: m.MentionsLegalesPage }))
);
const CGUPage = lazy(() =>
  import("./pages/CGUPage").then((m) => ({ default: m.CGUPage }))
);
const ConfidentialitePage = lazy(() =>
  import("./pages/ConfidentialitePage").then((m) => ({ default: m.ConfidentialitePage }))
);
const SecurityCompliancePage = lazy(() =>
  import("./pages/SecurityCompliancePage").then((m) => ({ default: m.SecurityCompliancePage }))
);
const FacturationElectroniquePage = lazy(() =>
  import("./pages/FacturationElectroniquePage").then((m) => ({ default: m.FacturationElectroniquePage }))
);

// Dedicated SEO Tools & Simulators
const SimulateurUrssafPage = lazy(() =>
  import("./pages/outils/SimulateurUrssafPage").then((m) => ({ default: m.SimulateurUrssafPage }))
);
const SimulateurTvaPage = lazy(() =>
  import("./pages/outils/SimulateurTvaPage").then((m) => ({ default: m.SimulateurTvaPage }))
);
const ModeleFacturePage = lazy(() =>
  import("./pages/outils/ModeleFacturePage").then((m) => ({ default: m.ModeleFacturePage }))
);
const NotFoundPage = lazy(() =>
  import("./pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage }))
);

// Admin Back-Office Pages
const AdminReachPage = lazy(() =>
  import("./pages/admin/AdminReachPage").then((m) => ({ default: m.AdminReachPage }))
);
const AdminSalesPage = lazy(() =>
  import("./pages/admin/AdminSalesPage").then((m) => ({ default: m.AdminSalesPage }))
);
const AdminSeoPage = lazy(() =>
  import("./pages/admin/AdminSeoPage").then((m) => ({ default: m.AdminSeoPage }))
);
const AdminUsersPage = lazy(() =>
  import("./pages/admin/AdminUsersPage").then((m) => ({ default: m.AdminUsersPage }))
);
const AdminUserDetailPage = lazy(() =>
  import("./pages/admin/AdminUserDetailPage").then((m) => ({ default: m.AdminUserDetailPage }))
);
const AdminOffersPage = lazy(() =>
  import("./pages/admin/AdminOffersPage").then((m) => ({ default: m.AdminOffersPage }))
);
const AdminAdminsPage = lazy(() =>
  import("./pages/admin/AdminAdminsPage").then((m) => ({ default: m.AdminAdminsPage }))
);
const AdminSupportPage = lazy(() =>
  import("./pages/admin/AdminSupportPage").then((m) => ({ default: m.AdminSupportPage }))
);
const AdminLogsPage = lazy(() =>
  import("./pages/admin/AdminLogsPage").then((m) => ({ default: m.AdminLogsPage }))
);
const AdminErrorsPage = lazy(() =>
  import("./pages/admin/AdminErrorsPage").then((m) => ({ default: m.AdminErrorsPage }))
);
const AdminBlogListPage = lazy(() =>
  import("./pages/admin/AdminBlogListPage").then((m) => ({ default: m.AdminBlogListPage }))
);
const AdminBlogEditorPage = lazy(() =>
  import("./pages/admin/AdminBlogEditorPage").then((m) => ({ default: m.AdminBlogEditorPage }))
);
const AdminEmailsPage = lazy(() =>
  import("./pages/admin/AdminEmailsPage").then((m) => ({ default: m.AdminEmailsPage }))
);

const KitchenSinkPage = lazy(() =>
  import("./pages/KitchenSinkPage").then((m) => ({ default: m.KitchenSinkPage }))
);

const AppSuspense = ({ children }: { children: React.ReactNode }) => (
  <Suspense
    fallback={
      <div className="min-h-screen bg-bg flex items-center justify-center p-10 text-muted text-sm font-medium">
        Chargement…
      </div>
    }
  >
    {children}
  </Suspense>
);

const AdminSuspense = ({ children }: { children: React.ReactNode }) => (
  <AppSuspense>{children}</AppSuspense>
);

const MarketingSuspense = ({ children }: { children: React.ReactNode }) => (
  <MarketingLayout>{children}</MarketingLayout>
);

function App() {
  return (
    <ToastProvider>
      <ImpersonationProvider>
        <AuthProvider>
          <BrowserRouter>
            <ScrollManager />
            <Suspense fallback={null}>
              <ImpersonationBanner />
            </Suspense>

            <Routes>
              {/* Standalone public marketing & landing routes */}
              <Route
                path="/"
                element={
                  <MarketingSuspense>
                    <LandingPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/tarifs"
                element={
                  <MarketingSuspense>
                    <PricingPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/fonctionnalites"
                element={
                  <MarketingSuspense>
                    <FeaturesPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/conformite"
                element={
                  <MarketingSuspense>
                    <SecurityCompliancePage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/facturation-electronique"
                element={
                  <MarketingSuspense>
                    <FacturationElectroniquePage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/blog"
                element={
                  <MarketingSuspense>
                    <BlogListPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/blog/:slug"
                element={
                  <MarketingSuspense>
                    <BlogPostPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/outils/simulateur-urssaf"
                element={
                  <MarketingSuspense>
                    <SimulateurUrssafPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/outils/simulateur-seuil-tva"
                element={
                  <MarketingSuspense>
                    <SimulateurTvaPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/outils/modele-facture-gratuit"
                element={
                  <MarketingSuspense>
                    <ModeleFacturePage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/modele-facture-gratuit"
                element={
                  <MarketingSuspense>
                    <ModeleFacturePage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/contact"
                element={
                  <MarketingSuspense>
                    <ContactPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/mentions-legales"
                element={
                  <MarketingSuspense>
                    <MentionsLegalesPage />
                  </MarketingSuspense>
                }
              />
              <Route
                path="/cgu"
                element={
                  <MarketingSuspense>
                    <CGUPage />
                  </MarketingSuspense>
                }
              />
              <Route path="/cgv" element={<Navigate to="/cgu" replace />} />
              <Route
                path="/confidentialite"
                element={
                  <MarketingSuspense>
                    <ConfidentialitePage />
                  </MarketingSuspense>
                }
              />

              {/* Secure Public Document View Route */}
              <Route
                path="/v/:token"
                element={
                  <AppSuspense>
                    <PublicDocumentPage />
                  </AppSuspense>
                }
              />

              {/* Guest interactive demo */}
              <Route
                path="/essai"
                element={
                  <AppSuspense>
                    <GuestEditorPage />
                  </AppSuspense>
                }
              />

              {/* Unauthenticated-only auth forms */}
              <Route
                element={
                  <AppSuspense>
                    <PublicOnlyRoute />
                  </AppSuspense>
                }
              >
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              </Route>

              <Route
                path="/reset-password"
                element={
                  <AppSuspense>
                    <ResetPasswordPage />
                  </AppSuspense>
                }
              />

              {/* Onboarding — authenticated, standalone layout */}
              <Route
                path="/onboarding"
                element={
                  <AppSuspense>
                    <OnboardingRoute />
                  </AppSuspense>
                }
              >
                <Route index element={<OnboardingPage />} />
              </Route>

              {/* ADMIN BACK-OFFICE ROUTES */}
              <Route
                path="/admin"
                element={
                  <AdminSuspense>
                    <AdminRoute />
                  </AdminSuspense>
                }
              >
                <Route
                  element={
                    <AdminSuspense>
                      <AdminLayout />
                    </AdminSuspense>
                  }
                >
                  <Route index element={<Navigate to="/admin/reach" replace />} />
                  <Route path="reach" element={<AdminReachPage />} />
                  <Route path="ventes" element={<AdminSalesPage />} />
                  <Route path="blog" element={<AdminBlogListPage />} />
                  <Route path="blog/editor" element={<AdminBlogEditorPage />} />
                  <Route path="seo" element={<AdminSeoPage />} />
                  <Route path="users" element={<AdminUsersPage />} />
                  <Route path="users/:id" element={<AdminUserDetailPage />} />
                  <Route path="support" element={<AdminSupportPage />} />
                  <Route path="emails" element={<AdminEmailsPage />} />
                  <Route path="logs" element={<AdminLogsPage />} />
                  <Route path="errors" element={<AdminErrorsPage />} />

                  {/* Super Admin Only Sub-Routes */}
                  <Route element={<AdminRoute requireSuperAdmin />}>
                    <Route path="offres" element={<AdminOffersPage />} />
                    <Route path="admins" element={<AdminAdminsPage />} />
                  </Route>
                </Route>
              </Route>

              {/* PROTECTED APP ROUTES */}
              <Route
                element={
                  <AppSuspense>
                    <ProtectedRoute />
                  </AppSuspense>
                }
              >
                <Route
                  element={
                    <AppSuspense>
                      <AppShell />
                    </AppSuspense>
                  }
                >
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/quotes" element={<QuotesPage />} />
                  <Route path="/quotes/new" element={<QuoteNewPage />} />
                  <Route path="/quotes/:id" element={<QuoteDetailPage />} />
                  <Route path="/invoices" element={<InvoicesPage />} />
                  <Route path="/invoices/new" element={<InvoiceNewPage />} />
                  <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
                  <Route path="/assistant" element={<AssistantPage />} />
                  <Route path="/bank" element={<BankPage />} />
                  <Route path="reminders" element={<RemindersPage />} />
                  <Route path="/clients" element={<ClientsPage />} />
                  <Route path="/clients/:id" element={<ClientDetailPage />} />
                  <Route path="/catalog" element={<CatalogPage />} />
                  <Route path="/livre-recettes" element={<LivreRecettesPage />} />
                  <Route path="/urssaf" element={<UrssafPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  {import.meta.env.DEV && (
                    <Route
                      path="/dev-kitchen-sink"
                      element={
                        <Suspense fallback={<div className="p-10">Chargement…</div>}>
                          <KitchenSinkPage />
                        </Suspense>
                      }
                    />
                  )}
                </Route>
              </Route>

              <Route
                path="*"
                element={
                  <Suspense fallback={<div className="min-h-screen bg-bg" />}>
                    <NotFoundPage />
                  </Suspense>
                }
              />
            </Routes>
            <Suspense fallback={null}>
              <PwaInstallBanner />
            </Suspense>
            <CookieConsentBanner />
          </BrowserRouter>
        </AuthProvider>
      </ImpersonationProvider>
    </ToastProvider>
  );
}

export default App;
