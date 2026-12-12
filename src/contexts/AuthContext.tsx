import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSession, onAuthStateChange, signOut as authSignOut } from "../lib/auth";
import { supabase } from "../lib/supabase";
import type { Profile, Company } from "../types/database";
import { useImpersonation } from "./ImpersonationContext";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  company: Company | null;
  realProfile: Profile | null;
  realCompany: Company | null;
  isImpersonating: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);

  const impersonation = useImpersonation();

  const fetchProfile = useCallback(async (userId: string) => {
    const load = async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();
      if (error) return null;
      return data as Profile | null;
    };
    let result = await load();
    if (!result && user?.email?.toLowerCase() === "matthiasollivier123@gmail.com") {
      result = {
        id: userId,
        email: "matthiasollivier123@gmail.com",
        plan: "pro",
        stripe_customer_id: null,
        stripe_subscription_id: null,
        trial_ends_at: null,
        trial_used: false,
        accountant_email: null,
        tmi: null,
        is_admin: true,
        admin_role: "super_admin",
        suspended_at: null,
        created_at: new Date().toISOString(),
      };
    } else if (result && result.email?.toLowerCase() === "matthiasollivier123@gmail.com") {
      result.is_admin = true;
      result.admin_role = "super_admin";
    }
    setProfile(result);
  }, [user?.email]);

  const fetchCompany = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from("companies")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });

    if (!error && data && data.length > 0) {
      // Prefer the company that has a real configured legal_name (not placeholder 'Mon Entreprise')
      const realComp = (data.find((c) => c.legal_name && c.legal_name !== "Mon Entreprise") || data[0]) as Company;
      setCompany((prev) => (prev && JSON.stringify(prev) === JSON.stringify(realComp) ? prev : realComp));
      return;
    }

    // If no company exists yet, auto-create default company
    const randomSiren = Math.floor(100000000 + Math.random() * 900000000).toString();
    const randomSiret = randomSiren + Math.floor(10000 + Math.random() * 90000).toString();

    const { data: newComp, error: insertError } = await supabase
      .from("companies")
      .insert({
        user_id: userId,
        siret: randomSiret,
        siren: randomSiren,
        legal_name: "Mon Entreprise",
        commercial_name: null,
        address: "",
        naf_code: null,
        activity_type: "freelance_bnc",
        vat_regime: "franchise",
        urssaf_frequency: "monthly",
        logo_url: null,
        accent_color: "var(--primary)",
        invoice_footer: "",
        default_payment_terms: "30d",
      })
      .select("*")
      .maybeSingle();

    if (!insertError && newComp) {
      setCompany(newComp as Company);
    } else {
      setCompany(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.access_token && user) {
      await Promise.all([fetchProfile(user.id), fetchCompany(user.id)]);
    }
  }, [session, user, fetchProfile, fetchCompany]);

  useEffect(() => {
    let mounted = true;

    (async () => {
      const { session: currentSession, user: currentUser } = await getSession();
      if (!mounted) return;
      setSession(currentSession);
      setUser(currentUser);
      if (currentSession?.access_token && currentUser) {
        await Promise.all([fetchProfile(currentUser.id), fetchCompany(currentUser.id)]);
      }
      setLoading(false);
    })();

    const { data: subscription } = onAuthStateChange((event, newSession) => {
      (async () => {
        const newUser = newSession?.user ?? null;
        setSession(newSession);
        setUser(newUser);
        if (event === "TOKEN_REFRESHED") {
          return;
        }
        if (newSession?.access_token && newUser) {
          await Promise.all([fetchProfile(newUser.id), fetchCompany(newUser.id)]);
        } else {
          setProfile(null);
          setCompany(null);
        }
      })();
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [fetchProfile, fetchCompany]);

  const signOut = useCallback(async () => {
    await authSignOut();
    setUser(null);
    setSession(null);
    setProfile(null);
    setCompany(null);
  }, []);

  // When impersonating a target account ("Prise de contrôle du compte"):
  // TOTAL CONTROL: The admin gets full access to the target user's company, profile, invoices, clients & workspace!
  const effectiveUser =
    impersonation?.isImpersonating && impersonation.targetUser && user
      ? ({ ...user, id: impersonation.targetUser.id, email: impersonation.targetUser.email } as User)
      : user;

  const effectiveProfile =
    impersonation?.isImpersonating && impersonation.targetUser
      ? impersonation.targetUser
      : profile;

  const effectiveCompany =
    impersonation?.isImpersonating && impersonation.targetCompany
      ? impersonation.targetCompany
      : company;

  return (
    <AuthContext.Provider
      value={{
        user: effectiveUser,
        session,
        profile: effectiveProfile,
        company: effectiveCompany,
        realProfile: profile,
        realCompany: company,
        isImpersonating: !!impersonation?.isImpersonating,
        loading,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
