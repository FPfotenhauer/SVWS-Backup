<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { laufStatus, laufTitel, type Lauf } from '@/stores/laeufe';
import type { SchemaErgebnis } from '@/stores/sicherung';
import { formatBytes, formatDatumZeit } from '@/utils/format';

/** Ausführliche Angaben zu einem abgeschlossenen Vorgang; `null`: geschlossen. */
const props = defineProps<{ lauf: Lauf | null }>();
const emit = defineEmits<{ schliessen: [] }>();

const SCHWERE = { ok: 'success', warnung: 'warn', fehler: 'error' } as const;

const untertitel = computed(() => {
  if (!props.lauf) return '';
  const vorgang = props.lauf.art === 'restore' ? 'Wiederherstellen' : props.lauf.format;
  return `${vorgang} · ${formatDatumZeit(props.lauf.zeit.getTime())}`;
});

function schwere(e: SchemaErgebnis): 'success' | 'warn' | 'error' {
  if (e.ok) return e.daten?.warnung ? 'warn' : 'success';
  return e.abgebrochen ? 'warn' : 'error';
}
const dauer = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
</script>

<template>
  <Dialog
    :visible="lauf !== null"
    modal
    :header="lauf ? laufTitel(lauf) : ''"
    :style="{ width: '56rem' }"
    :breakpoints="{ '960px': '94vw' }"
    @update:visible="(v: boolean) => !v && emit('schliessen')"
  >
    <div v-if="lauf" class="restore">
      <p class="gedaempft">{{ untertitel }}</p>

      <template v-if="lauf.art === 'sicherung'">
        <Message v-for="e in lauf.ergebnisse" :key="e.schema" :severity="schwere(e)" :closable="false">
          <div class="ergebnis">
            <strong>{{ e.schema }}</strong>
            <dl v-if="e.ok && e.daten">
              <dt>Datei</dt>
              <dd class="auswaehlbar">{{ e.daten.datei }}</dd>
              <dt>Größe</dt>
              <dd>
                {{ formatBytes(e.daten.bytes) }}
                <template v-if="'komprimiert' in e.daten && e.daten.komprimiert">(unkomprimiert {{ formatBytes(e.daten.bytesUnkomprimiert) }})</template>
              </dd>
              <dt>Dauer</dt>
              <dd>{{ dauer(e.daten.dauerMs) }}</dd>
              <dt>SHA-256</dt>
              <dd class="mono auswaehlbar">{{ e.daten.sha256 }}</dd>
            </dl>
            <p v-else class="auswaehlbar">{{ e.fehler }}</p>
            <p v-if="e.daten?.warnung">{{ e.daten.warnung }}</p>
          </div>
        </Message>
      </template>

      <Message v-else :severity="SCHWERE[laufStatus(lauf)]" :closable="false">
        <div class="ergebnis">
          <strong>{{ lauf.schema }}</strong>
          <p v-if="lauf.fehler" class="auswaehlbar">{{ lauf.fehler.fehler }}</p>
          <p v-if="lauf.fehler?.schemaUnvollstaendig">
            Das Zielschema „{{ lauf.schema }}“ ist unvollständig und sollte nicht verwendet werden.
          </p>
          <dl>
            <dt>Eingespielte Sicherung</dt>
            <dd class="auswaehlbar">{{ lauf.quelle }}</dd>
            <template v-if="lauf.daten">
              <dt>Ziel</dt>
              <dd>{{ lauf.daten.art === 'neu' ? 'neu angelegtes Schema' : 'vorhandenes Schema ersetzt' }}</dd>
              <dt>Größe der Sicherung</dt>
              <dd>{{ formatBytes(lauf.daten.bytes) }}</dd>
              <dt>Dauer</dt>
              <dd>{{ dauer(lauf.daten.dauerMs) }}</dd>
            </template>
            <template v-if="lauf.daten?.sicherung ?? lauf.fehler?.sicherung">
              <dt>Vorheriger Stand</dt>
              <dd class="auswaehlbar">{{ lauf.daten?.sicherung ?? lauf.fehler?.sicherung }}</dd>
            </template>
          </dl>
        </div>
      </Message>
    </div>

    <template #footer>
      <Button label="Schließen" icon="pi pi-check" @click="emit('schliessen')" />
    </template>
  </Dialog>
</template>
