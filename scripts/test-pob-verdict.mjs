// 50 = same as equipped; BALANCED: damage weighs 0.35/12%, EHP 0.25/10%, times 1.35 and 50. Usage: npm run test:verdict
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { judgeSlot, resolvePrimaryMetric } = require('../main/src/pob/pob-verdict.cjs');

let errors = 0;
let checked = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const BUILD = { main_skill_identity: { skill_id: 'IceShotPlayer', skill_name: 'Ice Shot', damage_owner: 'PLAYER' }, full_dps_skills: [] };
const base = (over = {}) => ({
  CombinedDPS: 1000,
  TotalDPS: 1000,
  TotalEHP: 10000,
  PhysicalMaximumHitTaken: 5000,
  FireMaximumHitTaken: 8000,
  ColdMaximumHitTaken: 8000,
  LightningMaximumHitTaken: 8000,
  ChaosMaximumHitTaken: 6000,
  Life: 2000,
  EnergyShield: 0,
  MovementSpeedMod: 1.1,
  FireResist: 75,
  ColdResist: 75,
  LightningResist: 75,
  ChaosResist: 0,
  FireResistMax: 75,
  ColdResistMax: 75,
  LightningResistMax: 75,
  ChaosResistMax: 75,
  ...over,
});
const judge = (cand, item = {}) => judgeSlot({ buildInfo: BUILD, baselineRaw: base(), candidateRaw: base(cand), item });

test('same item: sidegrade, score 50', () => {
  const r = judge({});
  assert.equal(r.verdict, 'SIDEGRADE');
  assert.equal(r.score, 50);
});

test('+10% damage: 50 + 0.35*(10/12)*1.35*50 = 69.7, meaningful upgrade', () => {
  const r = judge({ CombinedDPS: 1100, TotalDPS: 1100 });
  assert.equal(r.score, 69.7);
  assert.equal(r.verdict, 'MEANINGFUL_UPGRADE');
});

test('-6.5% damage: 37.2, meaningful downgrade (the in-game Victory Bane case)', () => {
  const r = judge({ CombinedDPS: 935, TotalDPS: 935 });
  assert.equal(r.score, 37.2);
  assert.equal(r.verdict, 'MEANINGFUL_DOWNGRADE');
});

test('damage change under 1% counts as no change', () => {
  const r = judge({ CombinedDPS: 1005, TotalDPS: 1005 });
  assert.equal(r.score, 50);
  assert.equal(r.verdict, 'SIDEGRADE');
});

test('+3% EHP: 50 + 0.25*0.3*1.35*50 = 55.1, minor upgrade', () => {
  const r = judge({ TotalEHP: 10300 });
  assert.equal(r.score, 55.1);
  assert.equal(r.verdict, 'MINOR_UPGRADE');
});

test('resistance cap lost holds +10% damage at sidegrade (ceiling 52.9)', () => {
  const r = judge({ CombinedDPS: 1100, TotalDPS: 1100, FireResist: 70 });
  assert.equal(r.verdict, 'SIDEGRADE');
  assert.equal(r.score, 52.9);
  assert.deepEqual(r.warnings.map((w) => w.code), ['RES_CAP_LOST']);
});

test('real gain and real loss: an upgrade score becomes a sidegrade', () => {
  // -10% damage, +12% EHP: 0.35*(-10/12) + 0.25*1 = -0.0417 -> 47.2, then the conflict reads it as 50.
  const r = judge({ CombinedDPS: 900, TotalDPS: 900, TotalEHP: 11200 });
  assert.equal(r.verdict, 'SIDEGRADE');
  assert.equal(r.score, 50);
});

test('real gain and real loss never soften a downgrade', () => {
  const r = judge({ CombinedDPS: 800, TotalDPS: 800, TotalEHP: 10400 });
  assert.equal(r.verdict, 'MEANINGFUL_DOWNGRADE');
});

test('continuous mana deficit warns without making an offensive upgrade unviable', () => {
  const r = judgeSlot({
    buildInfo: BUILD,
    baselineRaw: base({ ManaPerSecondCost: 50, ManaRegenRecovery: 60 }),
    candidateRaw: base({ ManaPerSecondCost: 70, ManaRegenRecovery: 60, CombinedDPS: 1300, TotalDPS: 1300 }),
    item: {},
  });
  assert.equal(r.verdict, 'MEANINGFUL_UPGRADE');
  assert.equal(r.warnings[0].code, 'MANA_SUSTAIN_DEFICIT');
  assert.deepEqual(r.warnings[0].values, { cand: 70, cap: 60 });
});

test('mana gained on hits and through leech contributes to modeled sustain', () => {
  const r = judgeSlot({
    buildInfo: BUILD,
    baselineRaw: base({ ManaPerSecondCost: 50, ManaRegenRecovery: 60, ManaLeechGainRate: 0 }),
    candidateRaw: base({ ManaPerSecondCost: 70, ManaRegenRecovery: 60, ManaLeechGainRate: 12, CombinedDPS: 1300, TotalDPS: 1300 }),
    item: {},
  });
  assert.equal(r.verdict, 'MEANINGFUL_UPGRADE');
  assert.equal(r.warnings.some((w) => w.code === 'MANA_SUSTAIN_DEFICIT'), false);
});

test('skill cost per use over available mana remains not viable', () => {
  const r = judge({ ManaCost: 65, ManaUnreserved: 60, CombinedDPS: 1300, TotalDPS: 1300 });
  assert.equal(r.verdict, 'NOT_VIABLE');
  assert.equal(r.warnings[0].code, 'MANA_COST_EXCEEDS_POOL');
});

test('item level above the character: not viable', () => {
  const r = judgeSlot({ buildInfo: BUILD, baselineRaw: base({ CharacterLevel: 80 }), candidateRaw: base({ CharacterLevel: 80 }), item: { level_req: 90 } });
  assert.equal(r.verdict, 'NOT_VIABLE');
  assert.equal(r.warnings[0].code, 'EQUIP_REQUIREMENT_NOT_MET');
  assert.equal(r.warnings[0].metric, 'level');
});

test('missing effective HP: uncertain, never a guess', () => {
  const r = judge({ TotalEHP: null, CombinedDPS: 1300, TotalDPS: 1300 });
  assert.equal(r.verdict, 'UNCERTAIN');
});

test('resistances come back with the cap state the card shows', () => {
  const r = judge({ FireResist: 70, ColdResist: 80 });
  const fire = r.resists.find((x) => x.key === 'fire');
  assert.deepEqual([fire.cur, fire.cand, fire.cap, fire.state], [75, 70, 75, 'CAP_LOST']);
  assert.equal(r.resists.length, 4);
});

test('damage metric: hit build uses TotalDPS', () => {
  assert.equal(resolvePrimaryMetric(BUILD, base()).field, 'TotalDPS');
});

test('damage metric: hit plus a material ignite uses CombinedDPS', () => {
  assert.equal(resolvePrimaryMetric(BUILD, base({ CombinedDPS: 1024, IgniteDPS: 24 })).field, 'CombinedDPS');
});

test('damage metric: ignite-dominant build uses IgniteDPS', () => {
  assert.equal(resolvePrimaryMetric(BUILD, base({ CombinedDPS: 1100, TotalDPS: 100, IgniteDPS: 1000 })).field, 'IgniteDPS');
});

test('damage metric: minion build reads the minion table', () => {
  const minion = { main_skill_identity: { skill_id: 'x', damage_owner: 'MINION' } };
  assert.equal(resolvePrimaryMetric(minion, { 'Minion.CombinedDPS': 500 }).field, 'Minion.CombinedDPS');
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `veredito do comparador: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
