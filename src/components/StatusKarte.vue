<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import Button from 'primevue/button';
import ProgressBar from 'primevue/progressbar';
import LaufDialog from '@/components/LaufDialog.vue';
import { istAnhebbar, istEinrichtbar, laufStatus, laufTitel, useLaeufeStore, type Lauf } from '@/stores/laeufe';
import { useSicherungStore } from '@/stores/sicherung';
import { formatBytes } from '@/utils/format';

/** So viele Vorgänge stehen ohne Aufklappen da. */
const KURZ = 3;

const sicherung = useSicherungStore();
const laeufe = useLaeufeStore();

const alleZeigen = ref(false);
const sichtbare = computed(() => (alleZeigen.value ? laeufe.liste : laeufe.liste.slice(0, KURZ)));
const gewaehlt = ref<Lauf | null>(null);

const SYMBOLE = { ok: 'pi-check-circle', warnung: 'pi-exclamation-triangle', fehler: 'pi-times-circle' };

const sekunden = computed(() => ((sicherung.fortschritt?.dauerMs ?? 0) / 1000).toFixed(0));
const prozent = computed(() => {
  const f = sicherung.fortschritt;
  return f?.bytesGesamt ? Math.min(100, Math.round((f.bytesGelesen / f.bytesGesamt) * 100)) : null;
});

/** Zweite Zeile der Karte: das Wichtigste, alles Weitere steht im Dialog. */
function kurztext(lauf: Lauf): string {
  if (lauf.art === 'schema') {
    if (lauf.vorgang === 'anlegen') return `Schule ${lauf.schulnummer}${lauf.schule ? ` · ${lauf.schule}` : ''} · Revision ${lauf.revision}`;
    return lauf.hinweis ?? (lauf.sicherung ? 'vorher gesichert, Sicherungen bleiben erhalten' : 'ohne neue Sicherung, vorhandene bleiben erhalten');
  }
  if (lauf.art === 'restore') {
    if (!lauf.daten) return lauf.fehler?.fehler ?? '';
    if (istEinrichtbar(lauf) && !lauf.anhebenFehler) {
      const stand = lauf.angehoben?.auf ?? lauf.stand?.revision;
      return `am SVWS-Server noch nicht eingerichtet · Revision ${stand}${istAnhebbar(lauf) ? `, nicht angehoben (Server: ${lauf.stand?.serverRevision})` : ''}`;
    }
    if (lauf.angehoben) return `von Revision ${lauf.angehoben.von} auf ${lauf.angehoben.auf} angehoben · aus ${lauf.quelle}`;
    if (lauf.anhebenFehler) return 'Anheben der Revision fehlgeschlagen';
    const revision = lauf.stand?.revision;
    if (istAnhebbar(lauf)) return `Revision ${revision}, nicht angehoben (Server: ${lauf.stand?.serverRevision}) · aus ${lauf.quelle}`;
    return typeof revision === 'number' ? `Revision ${revision} · aus ${lauf.quelle}` : `aus ${lauf.quelle}`;
  }
  const bytes = lauf.ergebnisse.reduce((summe, e) => summe + (e.daten?.bytes ?? 0), 0);
  if (lauf.ergebnisse.length === 1) {
    const [e] = lauf.ergebnisse;
    if (!e.ok) return e.fehler ?? '';
    return e.daten?.warnung ?? `${lauf.format} · ${formatBytes(bytes)}`;
  }
  const misslungen = lauf.ergebnisse.filter((e) => !e.ok).map((e) => e.schema);
  if (misslungen.length > 0) return `${lauf.format} · nicht gesichert: ${misslungen.join(', ')}`;
  const namen = lauf.ergebnisse.map((e) => e.schema).join(', ');
  return `${lauf.format} · ${formatBytes(bytes)} · ${namen}`;
}

// Der Status steht unter den Aktionen; in kleinen Fenstern holt ihn ein neuer Vorgang ins Bild.
const karte = ref<HTMLElement | null>(null);
watch(
  () => [sicherung.laufend, laeufe.liste.length] as const,
  async ([laufend, anzahl], [vorherLaufend, vorherAnzahl]) => {
    if (!(laufend && !vorherLaufend) && anzahl <= vorherAnzahl) return;
    await nextTick();
    karte.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  },
);
</script>

<template>
  <section v-if="sicherung.laufend || laeufe.liste.length > 0" ref="karte" class="karte status-karte" aria-label="Status">
    <h2>Status</h2>

    <div v-if="sicherung.laufend" class="laeuft" role="status">
      <div class="zeile">
        <span class="laeuft-text">
          <strong>„{{ sicherung.schema }}“ wird gesichert</strong>
          <span class="gedaempft">
            {{ sicherung.format }}<template v-if="sicherung.gesamt > 1"> · Schema {{ sicherung.position }} von {{ sicherung.gesamt }}</template>
            · {{ formatBytes(sicherung.fortschritt?.bytesGelesen ?? 0) }}
            <template v-if="sicherung.fortschritt?.bytesGesamt">von {{ formatBytes(sicherung.fortschritt.bytesGesamt) }}</template>
            · {{ sekunden }} s
          </span>
        </span>
        <Button label="Abbrechen" icon="pi pi-times" severity="danger" outlined size="small" @click="sicherung.abbrechen()" />
      </div>
      <ProgressBar v-if="prozent !== null" :value="prozent" :show-value="false" style="height: 0.4rem" />
      <ProgressBar v-else mode="indeterminate" style="height: 0.4rem" />
    </div>

    <ul v-if="laeufe.liste.length > 0" class="laeufe" aria-live="polite">
      <li v-for="lauf in sichtbare" :key="lauf.id">
        <button type="button" class="lauf" :class="`lauf--${laufStatus(lauf)}`" aria-haspopup="dialog" @click="gewaehlt = lauf">
          <i class="pi lauf-symbol" :class="SYMBOLE[laufStatus(lauf)]" aria-hidden="true" />
          <span class="lauf-text">
            <strong>{{ laufTitel(lauf) }}</strong>
            <span class="gedaempft">{{ kurztext(lauf) }}</span>
          </span>
          <span class="gedaempft lauf-zeit">{{ lauf.zeit.toLocaleTimeString('de-DE', { timeStyle: 'short' }) }}</span>
          <i class="pi pi-chevron-right gedaempft" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <Button
      v-if="laeufe.liste.length > KURZ"
      :label="alleZeigen ? 'Weniger anzeigen' : `Alle ${laeufe.liste.length} Vorgänge anzeigen`"
      severity="secondary"
      text
      size="small"
      @click="alleZeigen = !alleZeigen"
    />

    <LaufDialog :lauf="gewaehlt" @schliessen="gewaehlt = null" />
  </section>
</template>
