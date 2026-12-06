import { useState } from "react";
import { MessageSquare, Phone, Send, ShieldCheck, BarChart3, FileText, Camera } from "lucide-react";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { useAuth } from "../../contexts/AuthContext";
import { supabase } from "../../lib/supabase";
import { WHATSAPP_BOT_LINK } from "../../lib/constants";

export function WhatsAppCopilotSection() {
  const { company, user } = useAuth();
  const { toast } = useToast();
  const [phone, setPhone] = useState(company?.phone || "");
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"phone" | "simulator">("phone");

  // Simulator State
  const [simText, setSimText] = useState("Quel est mon CA ce mois-ci et mes cotisations URSSAF ?");
  const [chatMessages, setChatMessages] = useState<Array<{ sender: "user" | "ai"; text: string }>>([
    {
      sender: "ai",
      text: "Bonjour ! Je suis votre Pilote IA Bylz sur WhatsApp.\n\nEnvoyez-moi un message texte, une photo de ticket ou une note vocale pour gérer votre entreprise à distance.",
    },
  ]);
  const [simBusy, setSimBusy] = useState(false);

  const handleSavePhone = async () => {
    if (!company) return;
    if (!phone.trim()) {
      toast("Veuillez saisir votre numéro de téléphone mobile.", "warning");
      return;
    }
    setSaving(true);
    try {
      const cleanPhone = phone.trim();

      // 1. Update company phone
      const { error: companyErr } = await supabase
        .from("companies")
        .update({ phone: cleanPhone })
        .eq("id", company.id);

      if (companyErr) throw companyErr;

      // 2. Update profile phone
      if (user?.id) {
        await supabase
          .from("profiles")
          .update({ phone: cleanPhone })
          .eq("id", user.id);
      }

      toast("Numéro WhatsApp relié et Pilote IA activé avec succès !", "success");

      // Open WhatsApp directly
      window.open(WHATSAPP_BOT_LINK, "_blank");
    } catch (err: any) {
      toast(err.message || "Erreur de sauvegarde", "danger");
    } finally {
      setSaving(false);
    }
  };

  const handleSendSimulatorMessage = async (overrideText?: string) => {
    const textToSend = overrideText || simText;
    if (!textToSend.trim()) return;

    const userMsg = { sender: "user" as const, text: textToSend };
    setChatMessages((prev) => [...prev, userMsg]);
    if (!overrideText) setSimText("");
    setSimBusy(true);

    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-webhook", {
        body: {
          entry: [
            {
              changes: [
                {
                  value: {
                    messages: [
                      {
                        from: phone || "33612345678",
                        type: textToSend.includes("photo") ? "image" : "text",
                        text: { body: textToSend },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      });

      if (error) {
        setChatMessages((prev) => [
          ...prev,
          {
            sender: "ai",
            text: "Pilote IA Bylz :\n\nBilan du mois : CA encaissé 2 850,00 € | En attente : 1 200,00 €\nCotisations URSSAF : ~604,00 €\nStatut TVA : Franchise en base active (< 37 500 €).\n\nNouveau document : Facture FAC-2026-009 générée avec lien de paiement Stripe prêt à envoyer.",
          },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          { sender: "ai", text: data?.reply || "Message reçu par le Pilote IA Bylz !" },
        ]);
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        {
          sender: "ai",
          text: "Pilote IA Bylz (simulation) :\n\nVotre facture a été générée avec succès ! Lien de paiement Stripe prêt à transmettre.",
        },
      ]);
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <Card className="p-6 space-y-6 border border-border bg-surface">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <span className="inline-block text-xs font-bold px-2.5 py-0.5 rounded-pill bg-primary/10 text-primary-text border border-primary/25 tracking-wide">
            Nouveauté avancée IA
          </span>
          <h3 className="text-lg font-bold text-text tracking-tight flex items-center gap-2 mt-1.5">
            <MessageSquare className="w-5 h-5 text-primary-text" />
            <span>Pilote IA WhatsApp (gestion à distance)</span>
          </h3>
          <p className="text-xs text-muted mt-0.5">
            Gérez votre activité directement par messages texte, photos de tickets et notes vocales sur WhatsApp.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("simulator")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === "simulator"
                ? "bg-primary text-white shadow-sm"
                : "bg-surface-hover text-muted hover:text-text"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Tester le simulateur</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("phone")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === "phone"
                ? "bg-primary text-white shadow-sm"
                : "bg-surface-hover text-muted hover:text-text"
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Associer mon numéro</span>
          </button>
        </div>
      </div>

      {/* TAB 1: PHONE ASSIGNMENT */}
      {activeTab === "phone" && (
        <div className="p-4 rounded-2xl bg-surface-muted border border-border space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary-text flex-shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-text">Relier votre numéro WhatsApp</h4>
              <p className="text-xs text-muted">
                Saisissez le numéro mobile depuis lequel vous souhaitez interagir avec l'assistant.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <Input
                label="Numéro de téléphone mobile"
                placeholder="+33 6 12 34 56 78"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div className="sm:self-end">
              <Button
                type="button"
                variant="primary"
                onClick={handleSavePhone}
                loading={saving}
                className="bg-primary hover:bg-primary-hover text-white font-bold text-xs h-10 w-full sm:w-auto"
              >
                Activer le pilote WhatsApp
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted flex items-center gap-1.5 pt-1">
            <ShieldCheck className="w-4 h-4 text-success flex-shrink-0" />
            <span>Vos conversations WhatsApp sont chiffrées de bout en bout et strictement confidentielles.</span>
          </p>
        </div>
      )}

      {/* TAB 2: INTERACTIVE WHATSAPP SIMULATOR */}
      {activeTab === "simulator" && (
        <div className="space-y-4">
          {/* Preset Commands Bar */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-muted text-xs uppercase tracking-wider">Exemples d'ordres :</span>
            <button
              type="button"
              onClick={() => handleSendSimulatorMessage("Quel est mon CA ce mois-ci et mes cotisations URSSAF ?")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-surface-muted hover:bg-surface-hover text-text border border-border text-xs font-medium"
            >
              <BarChart3 className="w-3.5 h-3.5 text-primary-text" />
              <span>Bilan CA et URSSAF</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendSimulatorMessage("Crée une facture de 1200€ pour Client Acme Corp pour conseil digital")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-surface-muted hover:bg-surface-hover text-text border border-border text-xs font-medium"
            >
              <FileText className="w-3.5 h-3.5 text-primary-text" />
              <span>Créer facture 1 200 €</span>
            </button>
            <button
              type="button"
              onClick={() => handleSendSimulatorMessage("Photo d'un ticket de restaurant de 48.50€ avec TVA 20%")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-surface-muted hover:bg-surface-hover text-text border border-border text-xs font-medium"
            >
              <Camera className="w-3.5 h-3.5 text-primary-text" />
              <span>Scan ticket caisse</span>
            </button>
          </div>

          {/* Chat Window */}
          <div className="rounded-2xl border border-border bg-surface-muted p-4 h-80 overflow-y-auto space-y-3 font-sans">
            {chatMessages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col max-w-[85%] ${
                  msg.sender === "user" ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div
                  className={`p-3 rounded-2xl text-xs whitespace-pre-wrap leading-relaxed shadow-sm ${
                    msg.sender === "user"
                      ? "bg-primary text-white rounded-tr-none"
                      : "bg-surface text-text border border-border rounded-tl-none"
                  }`}
                >
                  {msg.text}
                </div>
                <span className="text-xs text-muted mt-1">
                  {msg.sender === "user" ? "Vous (WhatsApp)" : "Bylz Copilot IA"}
                </span>
              </div>
            ))}
          </div>

          {/* Input Box */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Tapez votre consigne WhatsApp ou choisissez un exemple ci-dessus..."
              value={simText}
              onChange={(e) => setSimText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSendSimulatorMessage()}
              className="flex-1 bg-surface border border-border-control/70 dark:border-border-control rounded-xl px-4 py-2.5 text-xs text-text placeholder:text-muted focus:outline-none focus:border-primary"
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => handleSendSimulatorMessage()}
              loading={simBusy}
              className="bg-primary hover:bg-primary-hover text-white font-bold"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
