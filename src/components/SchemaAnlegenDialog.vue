<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import ProgressBar from 'primevue/progressbar';
import RadioButton from 'primevue/radiobutton';
import { useSchemaverwaltungStore } from '@/stores/schemaverwaltung';

import { formatBytes, formatFormat } from '@/utils/format';
import { phasenProzent, phasenText } from '@/utils/phasen';
import type { AnlegeWeg } from '@/types/bridge';

/** Neues SVWS-Schema: leer mit Schulnummer, aus einem SQLite-Backup oder aus einem MariaDB-Dump (ADR 0013). */
const verwaltung = useSchemaverwaltungStore();

const WEGE: { wert: AnlegeWeg; titel: string; text: string }[] = [
  { wert: 'schulnummer', titel: 'Leeres Schema mit Schulnummer initialisieren', text: 'Aktuelle Revision, Name und Anschrift der Schule kommen aus dem Schulverzeichnis des SVWS-Servers.' },
  { wert: 'sqlite', titel: 'SQLite-Backup einlesen', text: 'Datei .sqlite, .sqlite3 oder .db, auch als .zip. Der SVWS-Server hebt sie auf seine aktuelle Revision an.' },
  { wert: 'dump', titel: 'MariaDB-Dump einlesen', text: 'Datei .sql oder .sql.gz, auch als .zip. Ist die Revision älter, werden Sie danach gefragt, ob sie angehoben werden soll.' },
];
const weg = computed({ get: () => verwaltung.weg, set: (w) => verwaltung.wegWaehlen(w) });
const prozent = computed(() => phasenProzent(verwaltung.anlegeFortschritt));
const laufText = computed(() =>
  verwaltung.weg === 'schulnummer' ? 'Das Schema wird angelegt. Das kann einige Minuten dauern …' : phasenText(verwaltung.anlegeFortschritt, verwaltung.weg === 'sqlite'),
);
const abbrechbar = computed(() => verwaltung.laeuft && verwaltung.weg !== 'schulnummer' && verwaltung.anlegeFortschritt?.phase !== 'einrichten');
const revisionsText = computed(() => {
  const { revision = null, serverRevision = null } = verwaltung.pruefung ?? {};
  return `Revision ${revision ?? 'nicht erkannt'} (SVWS-Server: ${serverRevision ?? 'nicht bekannt'})`;
});
</script>

<template>
  <Dialog
    :visible="verwaltung.offen === 'anlegen'"
    modal
    header="Neues Schema anlegen"
    :closable="!verwaltung.laeuft"
    :close-on-escape="!verwaltung.laeuft"
    :style="{ width: '46rem' }"
    @update:visible="(v: boolean) => !v && verwaltung.schliessen()"
  >
    <form id="anlegen-formular" class="restore" autocomplete="off" @submit.prevent="verwaltung.anlegen()">
      <div role="radiogroup" aria-label="Woraus soll das Schema entstehen?" class="wege">
        <div v-for="w in WEGE" :key="w.wert" class="weg">
          <RadioButton v-model="weg" :input-id="`weg-${w.wert}`" name="weg" :value="w.wert" :disabled="verwaltung.laeuft" />
          <label :for="`weg-${w.wert}`"><strong>{{ w.titel }}</strong><span class="gedaempft">{{ w.text }}</span></label>
        </div>
      </div>

      <div v-if="weg === 'schulnummer'" class="feld">
        <label for="anlegen-schulnummer">Schulnummer</label>
        <InputText
          id="anlegen-schulnummer"
          v-model="verwaltung.schulnummer"
          inputmode="numeric"
          maxlength="6"
          autocomplete="off"
          placeholder="sechs Ziffern"
          :invalid="verwaltung.schulnummer.length >= 6 && verwaltung.schulnummerFehler !== null"
          :disabled="verwaltung.laeuft"
          fluid
        />
        <small v-if="verwaltung.schulnummer.length >= 6 && verwaltung.schulnummerFehler" class="fehlt">{{ verwaltung.schulnummerFehler }}</small>
      </div>
      <div v-else class="feld">
        <label for="anlegen-datei">{{ weg === 'sqlite' ? 'SQLite-Backup' : 'MariaDB-Dump' }}</label>
        <div class="dateizeile">
          <InputText id="anlegen-datei" :model-value="verwaltung.datei?.pfad ?? ''" :title="verwaltung.datei?.pfad" readonly placeholder="Noch keine Datei ausgewählt" fluid />
          <Button label="Auswählen …" icon="pi pi-folder-open" severity="secondary" :disabled="verwaltung.laeuft" @click="verwaltung.dateiWaehlen()" />
        </div>
        <small v-if="verwaltung.dateiStatus === 'laeuft'" class="gedaempft" role="status">Datei wird geprüft …</small>
        <small v-else-if="verwaltung.dateiStatus === 'ok' && verwaltung.datei" class="gedaempft">
          {{ formatFormat(verwaltung.datei.format) }} · {{ formatBytes(verwaltung.datei.bytes) }} · {{ revisionsText }}
        </small>
        <small v-else-if="verwaltung.dateiFehler" class="fehlt" role="alert">{{ verwaltung.dateiFehler }}</small>
      </div>

      <div class="feld">
        <label for="anlegen-name">Name des Schemas</label>
        <InputText
          id="anlegen-name"
          v-model="verwaltung.name"
          spellcheck="false"
          autocomplete="off"
          placeholder="z. B. svws_schule"
          :invalid="verwaltung.name !== '' && verwaltung.nameFehler !== null"
          :disabled="verwaltung.laeuft"
          fluid
        />
        <small v-if="verwaltung.name !== '' && verwaltung.nameFehler" class="fehlt" role="alert">{{ verwaltung.nameFehler }}</small>
      </div>
      <div class="feld">
        <label for="anlegen-benutzer">Datenbankbenutzer des Schemas</label>
        <InputText
          id="anlegen-benutzer"
          v-model="verwaltung.benutzer"
          spellcheck="false"
          autocomplete="off"
          placeholder="z. B. SVWSAdmin"
          :disabled="verwaltung.laeuft"
          fluid
        />
      </div>
      <div class="feld">
        <label for="anlegen-kennwort">Kennwort</label>
        <Password
          v-model="verwaltung.kennwort"
          input-id="anlegen-kennwort"
          :feedback="false"
          toggle-mask
          autocomplete="new-password"
          :disabled="verwaltung.laeuft"
          fluid
        />
      </div>
      <p class="gedaempft">
        Mit diesem Benutzer (nicht „root“) greift der Server auf das Schema zu. Gibt es ihn schon, geben Sie sein bisheriges
        Kennwort an, sonst wird er neu angelegt. Der SVWS-Server speichert die Angaben, dieses Programm speichert das Kennwort nicht.
      </p>
      <div v-if="verwaltung.laeuft" role="status">
        <p>{{ laufText }}</p>
        <ProgressBar v-if="prozent !== null" :value="prozent" :show-value="false" style="height: 0.4rem" />
        <ProgressBar v-else mode="indeterminate" style="height: 0.4rem" />
      </div>
      <Message v-if="verwaltung.anlegeHindernis" severity="warn" :closable="false">{{ verwaltung.anlegeHindernis }}</Message>
      <Message v-if="verwaltung.fehler" severity="error" :closable="false" role="alert">
        <div class="ergebnis">
          <p>{{ verwaltung.fehler }}</p>
          <div v-if="verwaltung.unvollstaendig">
            <p>Das neue Schema „{{ verwaltung.unvollstaendig }}“ ist unvollständig.</p>
            <Button label="Unvollständiges Schema löschen" icon="pi pi-trash" severity="danger" outlined size="small" @click="verwaltung.restLoeschen()" />
          </div>
        </div>
      </Message>
    </form>
    <template #footer>
      <Button
        label="Abbrechen"
        severity="secondary"
        text
        :disabled="verwaltung.laeuft && !abbrechbar"
        @click="verwaltung.laeuft ? verwaltung.abbrechen() : verwaltung.schliessen()"
      />
      <Button type="submit" form="anlegen-formular" label="Anlegen" icon="pi pi-plus" :loading="verwaltung.laeuft" :disabled="!verwaltung.anlegbar" />
    </template>
  </Dialog>
</template>
