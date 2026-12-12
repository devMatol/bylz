import assert from "node:assert/strict";
import { chromium } from "playwright";

const URL = process.env.PREVIEW_URL || "http://localhost:4173/essai";
const SCREENSHOT_PATH = process.env.SCREENSHOT_PATH || "";

function normSpaces(s) {
  return String(s || "").replace(/\u00a0|\u202f/g, " ").replace(/\s+/g, " ").trim();
}

async function run() {
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: "chrome" });
  } catch {
    browser = await chromium.launch({ headless: true, channel: "msedge" });
  }

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL, { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle" });

    // Ferme la bannière cookies si présente pour dégager la vue
    const rejectCookies = page.getByRole("button", { name: /Tout refuser/i });
    if (await rejectCookies.isVisible().catch(() => false)) {
      await rejectCookies.click();
    }

    // 1. Aucun champ Remise ligne caché en double en mode compact (/essai)
    const lineDiscountInputs = page.locator('[data-testid="line-discount-input"]');
    const count = await lineDiscountInputs.count();
    assert.equal(count, 2, `Attendu 2 champs remise (1 par ligne démo), trouvé ${count}`);
    assert.equal(await lineDiscountInputs.nth(0).isVisible(), true);
    assert.equal(await lineDiscountInputs.nth(1).isVisible(), true);

    // 2. Saisie au clavier d'une remise ligne de 10 % sur la ligne 1 (1200 -> 1080)
    const firstInput = lineDiscountInputs.nth(0);
    await firstInput.click();
    await page.keyboard.type("10");
    const activeVal = await page.evaluate(() => document.activeElement?.value);
    assert.equal(activeVal, "10", `La valeur saisie dans Remise ligne doit être '10', trouvé '${activeVal}'`);

    // 3. Bascule de la remise globale sur € puis saisie de 50 € (1080 + 350 - 50 = 1380)
    const globalToggle = page.locator('[data-testid="global-discount-toggle"]');
    assert.equal(await globalToggle.textContent(), "%");
    await globalToggle.click();
    assert.equal(await globalToggle.textContent(), "€");

    const globalInput = page.locator('[data-testid="global-discount-input"]');
    await globalInput.click();
    await page.keyboard.type("50");
    assert.equal(await globalInput.inputValue(), "50");

    // 4. Vérification des totaux affichés (éditeur, aperçu et barre sticky Montant TTC)
    const editorHt = normSpaces(await page.locator('[data-testid="editor-total-ht"]').textContent());
    const editorTtc = normSpaces(await page.locator('[data-testid="editor-total-ttc"]').textContent());
    const stickyTtc = normSpaces(await page.locator('[data-testid="sticky-total-ttc"]').textContent());
    const bodyText = normSpaces(await page.evaluate(() => document.body.innerText));

    assert.equal(editorHt, "1 380,00 €", `Total HT éditeur attendu '1 380,00 €', trouvé '${editorHt}'`);
    assert.equal(editorTtc, "1 380,00 €", `Total TTC éditeur attendu '1 380,00 €', trouvé '${editorTtc}'`);
    assert.equal(stickyTtc, "1 380,00 €", `Barre sticky TTC attendue '1 380,00 €', trouvé '${stickyTtc}'`);
    assert.ok(bodyText.includes("-10%"), "L'aperçu doit afficher la remise ligne -10%");
    assert.ok(bodyText.includes("Remise globale"), "L'aperçu et l'éditeur doivent afficher Remise globale");
    assert.ok(bodyText.includes("-50,00 €"), "L'aperçu doit afficher -50,00 €");
    assert.ok(bodyText.includes("Total HT avant remise"), "Doit afficher Total HT avant remise");
    assert.ok(bodyText.includes("1 550,00 €"), "Doit afficher le HT avant remise 1 550,00 €");

    if (SCREENSHOT_PATH) {
      await page.screenshot({ path: SCREENSHOT_PATH, fullPage: true });
    }

    console.log(
      JSON.stringify({
        ok: true,
        lineInputsCount: count,
        typedLineDiscount: activeVal,
        globalDiscountToggle: "€",
        editorHt,
        editorTtc,
        stickyTtc,
      })
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
