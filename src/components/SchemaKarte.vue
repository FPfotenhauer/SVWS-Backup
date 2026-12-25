<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Tag from 'primevue/tag';
import SchemaDialog from '@/components/SchemaDialog.vue';
import { useLaeufeStore } from '@/stores/laeufe';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore, zeitpunktVon } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { formatBytes, formatDatumZeit } from '@/utils/format';
import { kompakteUebersicht, sicherungenVon, type SchemaDetails } from '@/utils/schemaUebersicht';

/** Namen der links ausgewählten Schemas. */
const props = defineProps<{ auswahl: string[] }>();

const sitzung = useSitzungStore();
const sicherung = useSicherungStore();
const sicherungen = useSicherungenStore();
const laeufe = useLaeufeStore();

const dialogOffen = ref(false);

// Die letzte Sicherung kommt aus dem Sicherungsordner: neu lesen, wenn er wechselt oder ein Vorgang fertig ist.
onMounted(() => void sicherungen.laden());
watch(
  () => [sicherung.zielordner, laeufe.liste.length],
  () => void sicherungen.laden(),
);

const datenbank = computed(() => (sitzung.verbindung ? `${sitzung.verbindung.host}:${sitzung.verbindung.port}` : null));
const bekannt = computed(() => sicherungen.geladen && sicherungen.fehler === null && sicherung.zielordner !== null);

const details = computed<SchemaDetails[]>(() =>
  sitzung.schemata
    .filter((s) => props.auswahl.includes(s.name))
    .map((eintrag) => ({
      eintrag,
      svws: sitzung.svwsInfo(eintrag.name),
      sicherungen: bekannt.value
        ? sicherungenVon(sicherungen.liste, eintrag.name, datenbank.value).toSorted((a, b) => zeitpunktVon(b) - zeitpunktVon(a))
        : null,
    })),
);
const einzeln = computed(() => (details.value.length === 1 ? details.value[0] : null));

function letzteSicherung(d: SchemaDetails): string {
  if (d.sicherungen === null) return 'nicht bekannt';
  return d.sicherungen.length > 0 ? formatDatumZeit(zeitpunktVon(d.sicherungen[0])) : 'noch keine';
}
</script>

<template>
  <button v-if="details.length > 0" type="button" class="karte schema-karte" aria-haspopup="dialog" @click="dialogOffen = true">
    <i class="pi pi-info-circle kachel-symbol" aria-hidden="true" />
    <span class="lauf-text">
      <template v-if="einzeln">
        <strong class="schema-karte-titel">
          {{ einzeln.eintrag.name }}
          <Tag v-if="einzeln.svws?.verdorben" value="verdorben" severity="danger" />
          <Tag v-if="einzeln.svws?.deaktiviert" value="deaktiviert" severity="warn" />
        </strong>
        <span class="schema-werte">
          <span><span class="gedaempft">Revision</span> {{ einzeln.svws?.revision ?? '–' }}</span>
          <span><span class="gedaempft">Tabellen</span> {{ einzeln.eintrag.tabellen }}</span>
          <span><span class="gedaempft">Größe</span> {{ formatBytes(einzeln.eintrag.bytes) }}</span>
          <span><span class="gedaempft">Letzte Sicherung</span> {{ letzteSicherung(einzeln) }}</span>
        </span>
      </template>
      <template v-else>
        <strong class="schema-karte-titel">{{ details.length }} Schemas</strong>
        <span class="gedaempft">{{ kompakteUebersicht(details) }}</span>
      </template>
    </span>
    <i class="pi pi-chevron-right gedaempft" aria-hidden="true" />
  </button>

  <SchemaDialog v-model:offen="dialogOffen" :details="details" />
</template>
