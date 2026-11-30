import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidSiren,
  planDraftMigration,
  isDemoClient,
  type GuestInvoiceDraft,
} from '../src/lib/guestDraft.ts';

describe('migrateGuestDraft Domain & Constraint Logic', () => {
  describe('isValidSiren (9-digit French SIREN with Luhn formula)', () => {
    it('validates real SIRENs with correct Luhn checksum', () => {
      // 552 032 534 (Google France)
      assert.equal(isValidSiren('552032534'), true);
      assert.equal(isValidSiren('552 032 534'), true);
      // 732 829 320 (Peugeot)
      assert.equal(isValidSiren('732829320'), true);
      // 542 051 180 (TotalEnergies)
      assert.equal(isValidSiren('542051180'), true);
    });

    it('rejects fake, zero-filled, or corrupted SIRENs', () => {
      // 803 245 912 (fake demo SIREN) -> Luhn sum = 33 -> invalid
      assert.equal(isValidSiren('803245912'), false);
      // All zeros
      assert.equal(isValidSiren('000000000'), false);
      // Bad Luhn
      assert.equal(isValidSiren('123456789'), false);
      // Non-9 digits or characters
      assert.equal(isValidSiren('12345678'), false);
      assert.equal(isValidSiren('1234567890'), false);
      assert.equal(isValidSiren('12345678A'), false);
      assert.equal(isValidSiren(''), false);
      assert.equal(isValidSiren(null), false);
      assert.equal(isValidSiren(undefined), false);
    });
  });

  describe('planDraftMigration behavior', () => {
    it('unmodified demo client (Acme Studio SARL) NEVER creates a client in DB and keeps draft lines', () => {
      const demoDraft: GuestInvoiceDraft = {
        clientName: 'Acme Studio SARL',
        clientEmail: 'comptabilite@acme.fr',
        clientType: 'b2b',
        clientSiren: '803245912',
        lines: [
          { description: 'Création de site vitrine', quantity: 1, unitPrice: 1200, nature: 'service' }
        ],
        issueDate: '2026-11-27',
        dueDate: '2026-12-27',
        paymentTerms: '30d',
        note: '',
      };

      const plan = planDraftMigration(demoDraft);
      assert.ok(plan);
      assert.equal(plan.shouldCreateClient, false);
      assert.equal(plan.isDemoClient, true);
      assert.equal(plan.lines.length, 1);
      assert.equal(plan.lines[0].description, 'Création de site vitrine');
      assert.equal(plan.clientSiren, undefined);
    });

    it('B2B client entered with a valid Luhn SIREN creates a B2B client with validated SIREN', () => {
      const customB2bDraft: GuestInvoiceDraft = {
        clientName: 'Google France',
        clientEmail: 'billing@google.com',
        clientType: 'b2b',
        clientSiren: '552 032 534',
        lines: [
          { description: 'Conseil SEO', quantity: 2, unitPrice: 800, nature: 'service' }
        ],
        issueDate: '2026-11-27',
        dueDate: '2026-12-27',
        paymentTerms: '30d',
        note: 'Projet Q4',
      };

      const plan = planDraftMigration(customB2bDraft);
      assert.ok(plan);
      assert.equal(plan.shouldCreateClient, true);
      assert.equal(plan.clientType, 'b2b');
      assert.equal(plan.clientName, 'Google France');
      assert.equal(plan.clientSiren, '552032534');
      assert.equal(plan.clientEmail, 'billing@google.com');
      assert.equal(plan.note, 'Projet Q4');
      assert.equal(plan.lines.length, 1);
    });

    it('B2B client entered WITHOUT a valid SIREN does NOT import client and retains name in draft note', () => {
      const b2bNoSirenDraft: GuestInvoiceDraft = {
        clientName: 'Cabinet Martin Avocats',
        clientEmail: 'contact@martin-avocats.fr',
        clientType: 'b2b',
        clientSiren: '123456789', // Invalid Luhn checksum
        lines: [
          { description: 'Audit juridique', quantity: 1, unitPrice: 1500, nature: 'service' }
        ],
        issueDate: '2026-11-27',
        dueDate: '2026-12-27',
        paymentTerms: '30d',
        note: 'Accompagnement annuel',
      };

      const plan = planDraftMigration(b2bNoSirenDraft);
      assert.ok(plan);
      assert.equal(plan.shouldCreateClient, false);
      assert.equal(plan.isDemoClient, false);
      assert.equal(plan.note, 'Client : Cabinet Martin Avocats\nAccompagnement annuel');
      assert.equal(plan.lines.length, 1);
      assert.equal(plan.clientSiren, undefined);
    });

    it('B2C client does NOT require SIREN and creates client with type b2c and null siren', () => {
      const b2cDraft: GuestInvoiceDraft = {
        clientName: 'Claire Legrand',
        clientEmail: 'claire.legrand@example.com',
        clientType: 'b2c',
        lines: [
          { description: 'Coaching individuel', quantity: 3, unitPrice: 90, nature: 'service' }
        ],
        issueDate: '2026-11-27',
        dueDate: '2026-11-27',
        paymentTerms: 'reception',
        note: '',
      };

      const plan = planDraftMigration(b2cDraft);
      assert.ok(plan);
      assert.equal(plan.shouldCreateClient, true);
      assert.equal(plan.clientType, 'b2c');
      assert.equal(plan.clientName, 'Claire Legrand');
      assert.equal(plan.clientSiren, null);
      assert.equal(plan.lines.length, 1);
    });

    it('invalid or empty lines are safely filtered out before transfer', () => {
      const draftWithBadLines: GuestInvoiceDraft = {
        clientName: 'Claire Legrand',
        clientEmail: 'claire@example.com',
        clientType: 'b2c',
        lines: [
          { description: '   ', quantity: 1, unitPrice: 100, nature: 'service' }, // empty description
          { description: 'Ligne valide', quantity: 0, unitPrice: 50, nature: 'service' }, // quantity 0 invalid
          { description: 'Ligne prix négatif', quantity: 1, unitPrice: -20, nature: 'service' }, // price < 0
          { description: 'Prestation réelle', quantity: 2, unitPrice: 400, nature: 'service' }, // valid
        ],
        issueDate: '2026-11-27',
        dueDate: '2026-12-27',
        paymentTerms: '30d',
        note: '',
      };

      const plan = planDraftMigration(draftWithBadLines);
      assert.ok(plan);
      assert.equal(plan.lines.length, 1);
      assert.equal(plan.lines[0].description, 'Prestation réelle');
      assert.equal(plan.lines[0].quantity, 2);
      assert.equal(plan.lines[0].unitPrice, 400);
    });

    it('ensures no branch ever generates 000000000 or 803245912 as client SIREN', () => {
      const candidates: GuestInvoiceDraft[] = [
        { clientName: 'Acme Studio SARL', clientType: 'b2b', clientSiren: '803245912', lines: [], issueDate: '', dueDate: '', paymentTerms: '30d', note: '' },
        { clientName: 'Acme', clientType: 'b2b', lines: [], issueDate: '', dueDate: '', paymentTerms: '30d', note: '' },
        { clientName: 'Test Inc', clientType: 'b2b', lines: [], issueDate: '', dueDate: '', paymentTerms: '30d', note: '' },
        { clientName: 'Sans Siren', clientType: 'b2b', clientSiren: '', lines: [], issueDate: '', dueDate: '', paymentTerms: '30d', note: '' },
      ];

      for (const c of candidates) {
        const plan = planDraftMigration(c);
        if (plan && plan.clientSiren) {
          assert.notEqual(plan.clientSiren, '000000000');
          assert.notEqual(plan.clientSiren, '803245912');
        }
      }
    });
  });
});
