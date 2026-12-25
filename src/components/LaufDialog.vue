<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { useRestoreStore } from '@/stores/restore';
import { istAnhebbar, istEinrichtbar, laufStatus, laufTitel, type Lauf, type RestoreLauf } from '@/stores/laeufe';
import type { SchemaErgebnis } from '@/stores/sicherung';
import { formatBytes, formatDatumZeit } from '@/utils/format';

/** Ausführliche Angaben zu einem abgeschlossenen Vorgang; `null`: geschlossen. */
const props = defineProps<{ lauf: Lauf | null }>();
const emit = defineEmits<{ schliessen: [] }>();

const restore = useRestoreStore();

function revisionsText(lauf: RestoreLauf): string {
  if (lauf.angehoben) return `${lauf.angehoben.auf} (angehoben von ${lauf.angehoben.von})`;
  if (!lauf.stand) return 'nicht bekannt';
  const { revision, serverRevision } = lauf.stand;
  if (revision === null) return 'kein SVWS-Schema';
  return `${revision} (SVWS-Server: ${serverRevision ?? 'nicht bekannt'})`;
}
function einrichten(lauf: RestoreLauf): void {
  emit('schliessen');
  restore.einrichtenFragen(lauf);
}
function anheben(lauf: RestoreLauf): void {
  emit('schliessen');
  restore.anhebenFragen(lauf);
}

const SCHWERE = { ok: 'success', warnung: 'warn', fehler: 'error' } as const;

const untertitel = computed(() => {
  if (!props.lauf) return '';
  const { lauf } = props;
  const vorgang =
    lauf.art === 'sicherung' ? lauf.format : lauf.art === 'restore' ? 'Wiederherstellen' : lauf.vorgang === 'anlegen' ? 'Neues Schema' : 'Schema löschen';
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

      <Message v-else-if="lauf.art === 'schema'" :severity="SCHWERE[laufStatus(lauf)]" :closable="false">
        <div class="ergebnis">
          <strong>{{ lauf.schema }}</strong>
          <dl v-if="lauf.vorgang === 'anlegen'">
            <dt>Schule</dt>
            <dd class="auswaehlbar">{{ lauf.schulnummer }}<template v-if="lauf.schule"> · {{ lauf.schule }}</template></dd>
            <dt>Revision</dt>
            <dd>{{ lauf.revision }}</dd>
            <dt>Datenbankbenutzer</dt>
            <dd class="auswaehlbar">{{ lauf.benutzer }}</dd>
          </dl>
          <dl v-else>
            <dt>Sicherung vor dem Löschen</dt>
            <dd class="auswaehlbar">{{ lauf.sicherung ?? 'keine' }}</dd>
          </dl>
          <p v-if="lauf.vorgang === 'loeschen'">Vorhandene Sicherungen sind erhalten. Wiederherstellen: „Gelöschtes Schema …“.</p>
          <p v-if="lauf.hinweis">{{ lauf.hinweis }}</p>
        </div>
      </Message>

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
              <dt>Revision</dt>
              <dd>{{ revisionsText(lauf) }}</dd>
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
          <p v-if="lauf.anhebenFehler">Anheben: {{ lauf.anhebenFehler }}</p>
          <p v-if="lauf.einrichtenFehler">Einrichten am SVWS-Server: {{ lauf.einrichtenFehler }}</p>
        </div>
      </Message>
      <Message v-if="lauf.art === 'restore' && istEinrichtbar(lauf)" severity="warn" :closable="false">
        Das Schema ist am SVWS-Server noch nicht eingerichtet; Benutzer können sich dort noch nicht anmelden.
      </Message>
    </div>

    <template #footer>
      <Button
        v-if="lauf?.art === 'restore' && istAnhebbar(lauf)"
        :label="`Auf Revision ${lauf.stand?.serverRevision} anheben …`"
        icon="pi pi-arrow-up"
        severity="secondary"
        @click="anheben(lauf)"
      />
      <Button
        v-if="lauf?.art === 'restore' && istEinrichtbar(lauf)"
        label="Am SVWS-Server einrichten …"
        icon="pi pi-server"
        severity="secondary"
        @click="einrichten(lauf)"
      />
      <Button label="Schließen" icon="pi pi-check" @click="emit('schliessen')" />
    </template>
  </Dialog>
</template>
