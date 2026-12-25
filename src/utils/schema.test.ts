import { describe, expect, it } from 'vitest';
import { pruefeNeuenSchemanamen, schlageSchemanamenVor } from './schema';

describe('pruefeNeuenSchemanamen', () => {
  it('akzeptiert gültige, freie Namen', () => {
    expect(pruefeNeuenSchemanamen('svws_restore_20261225', ['svws_schule'])).toBeNull();
  });

  it.each([
    ['', 'Namen'],
    ['--x', 'Erlaubt'],
    ['a b', 'Erlaubt'],
    ['a`b', 'Erlaubt'],
    ['a'.repeat(65), 'Erlaubt'],
    ['mysql', 'reserviert'],
    ['Information_Schema', 'reserviert'],
    ['svws_schule', 'gibt es schon'],
    ['SVWS_SCHULE', 'gibt es schon'],
  ])('lehnt %j ab', (name, teil) => {
    expect(pruefeNeuenSchemanamen(name, ['svws_schule'])).toContain(teil);
  });
});

describe('schlageSchemanamenVor', () => {
  const tag = new Date(2026, 11, 25);

  it('bildet <schema>_restore_<Datum>', () => {
    expect(schlageSchemanamenVor('svws_schule', [], tag)).toBe('svws_schule_restore_20261225');
  });

  it('nimmt svws, wenn der Dateiname kein Schema verrät', () => {
    expect(schlageSchemanamenVor(null, [], tag)).toBe('svws_restore_20261225');
  });

  it('weicht einem vorhandenen Namen aus', () => {
    expect(schlageSchemanamenVor('s', ['s_restore_20261225'], tag)).toBe('s_restore_20261225-2');
    expect(schlageSchemanamenVor('s', ['s_restore_20261225', 's_restore_20261225-2'], tag)).toBe('s_restore_20261225-3');
  });

  it('bleibt auch bei langen Namen zulässig', () => {
    const name = schlageSchemanamenVor('x'.repeat(64), [], tag);
    expect(pruefeNeuenSchemanamen(name, [])).toBeNull();
  });
});
