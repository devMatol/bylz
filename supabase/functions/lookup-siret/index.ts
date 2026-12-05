import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { logEdgeFunctionError } from "../_shared/log-error.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, *, Authorization, Content-Type, Apikey, X-Client-Info",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const query = String(body?.siret || "").replace(/\D/g, "");

    if (!query || !/^(\d{9}|\d{14})$/.test(query)) {
      return new Response(
        JSON.stringify({ error: "SIRET (14 chiffres) ou SIREN (9 chiffres) invalide" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const sirenPrefix = query.slice(0, 9);

    // 1. Official Free French State Open API (https://recherche-entreprises.api.gouv.fr)
    try {
      const openGovRes = await fetch(
        `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(query)}`
      );
      if (openGovRes.ok) {
        const govJson = await openGovRes.json();
        const results = Array.isArray(govJson?.results) ? govJson.results : [];
        const firstResult =
          results.find(
            (r: any) =>
              r?.siren === sirenPrefix ||
              r?.siege?.siret === query ||
              r?.matching_etablissements?.some((e: any) => e?.siret === query)
          ) || results[0];

        if (firstResult) {
          const matchingList = Array.isArray(firstResult.matching_etablissements)
            ? firstResult.matching_etablissements
            : [];
          const siege = firstResult.siege;

          let etab: any;
          if (query.length === 14) {
            etab =
              matchingList.find((e: any) => e?.siret === query) ||
              (siege?.siret === query ? siege : undefined);
          }
          if (!etab) {
            const activeMatching = matchingList.find((e: any) => e?.etat_administratif === "A");
            if (siege && (!siege.etat_administratif || siege.etat_administratif === "A")) {
              etab = siege;
            } else if (activeMatching) {
              etab = activeMatching;
            } else {
              etab = siege || matchingList[0] || {};
            }
          }

          const legalName = firstResult.nom_complet || firstResult.nom_raison_sociale || "Entreprise";
          const postalCode = etab.code_postal || "";
          const city = etab.libelle_commune || "";
          const address =
            etab.adresse ||
            etab.adresse_complete ||
            `${postalCode} ${city}`.trim();
          const nafCode = etab.activite_principale || firstResult.activite_principale || "";
          const legalUnitActive = firstResult.etat_administratif === "A";
          const active = etab.etat_administratif
            ? etab.etat_administratif === "A"
            : legalUnitActive;
          const resolvedSiret = etab.siret || siege?.siret || (query.length === 14 ? query : "");
          const activeSiege =
            siege &&
            siege.etat_administratif === "A" &&
            siege.siret &&
            siege.siret !== resolvedSiret
              ? {
                  siret: siege.siret,
                  address:
                    siege.adresse ||
                    siege.adresse_complete ||
                    `${siege.code_postal || ""} ${siege.libelle_commune || ""}`.trim(),
                  postal_code: siege.code_postal || "",
                  city: siege.libelle_commune || "",
                  naf_code: siege.activite_principale || firstResult.activite_principale || "",
                }
              : null;

          return new Response(
            JSON.stringify({
              siret: resolvedSiret,
              siren: firstResult.siren || resolvedSiret.slice(0, 9) || sirenPrefix,
              legal_name: legalName,
              address,
              postal_code: postalCode,
              city,
              naf_code: nafCode,
              naf_label: "",
              active,
              legal_unit_active: legalUnitActive,
              categorie_juridique: String(firstResult.nature_juridique || ""),
              active_siege: activeSiege,
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
    } catch (e) {
      console.warn("Recherche-entreprises API fallback error:", e);
    }

    // 2. Official INSEE API (if INSEE_API_TOKEN secret is configured and SIRET is 14 digits)
    const token = Deno.env.get("INSEE_API_TOKEN");
    if (token && query.length === 14) {
      const apiRes = await fetch(`https://api.insee.fr/api-sirene/3.11/siret/${query}`, {
        headers: {
          "X-INSEE-Api-Key-Integration": token,
          Accept: "application/json",
        },
      });

      if (apiRes.ok) {
        const json = await apiRes.json();
        const etab = json?.etablissement || {};
        const unite = etab.uniteLegale || {};
        const adresse = etab.adresseEtablissement || {};
        const periodes = Array.isArray(etab.periodesEtablissement)
          ? etab.periodesEtablissement
          : etab.periodeEtablissement
            ? [etab.periodeEtablissement]
            : [];
        const currentPeriode = periodes[0] || {};
        const unitePeriode = Array.isArray(unite.periodesUniteLegale)
          ? unite.periodesUniteLegale[0] || {}
          : {};

        const addressParts = [
          adresse.numeroVoieEtablissement,
          adresse.typeVoieEtablissement,
          adresse.libelleVoieEtablissement,
          adresse.codePostalEtablissement,
          adresse.libelleCommuneEtablissement,
        ].filter(Boolean);

        const legalName =
          unite.denominationUniteLegale ||
          unitePeriode.denominationUniteLegale ||
          `${unite.prenomUsuelUniteLegale || ""} ${unite.nomUniteLegale || ""}`.trim() ||
          "Entreprise";

        const legalUnitState =
          unite.etatAdministratifUniteLegale || unitePeriode.etatAdministratifUniteLegale;

        return new Response(
          JSON.stringify({
            siret: etab.siret || query,
            siren: etab.siren || query.slice(0, 9),
            legal_name: legalName,
            address: addressParts.join(" "),
            postal_code: adresse.codePostalEtablissement || "",
            city: adresse.libelleCommuneEtablissement || "",
            naf_code: etab.activitePrincipaleEtablissement || unite.activitePrincipaleUniteLegale || "",
            naf_label: "",
            active: currentPeriode.etatAdministratifEtablissement === "A",
            legal_unit_active: legalUnitState ? legalUnitState === "A" : currentPeriode.etatAdministratifEtablissement === "A",
            categorie_juridique: String(
              unite.categorieJuridiqueUniteLegale ||
              unitePeriode.categorieJuridiqueUniteLegale ||
              ""
            ),
            active_siege: null,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    return new Response(
      JSON.stringify({ error: "SIRET introuvable dans le registre officiel." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    await logEdgeFunctionError({ functionName: "lookup-siret", err, req });
    return new Response(
      JSON.stringify({ error: err.message || "Erreur interne" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
