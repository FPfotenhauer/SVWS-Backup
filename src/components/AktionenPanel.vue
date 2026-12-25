<script setup lang="ts">
import { computed, onMounted } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { useUmgebungStore } from '@/stores/umgebung';

/** Namen der links ausgewählten Schemas. */
const props = defineProps<{ auswahl: string[] }>();

const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sicherungen = useSicherungenStore();
const sitzung = useSitzungStore();
const umgebung = useUmgebungStore();
onMounted(() => void sicherung.laden());

const anzahl = computed(() => props.auswahl.length);
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);
const ohneOrdner = computed(() => sicherung.zielordner === null);

/** Was außer der Auswahl fehlt; steht sichtbar in der Kachel, weil gesperrte Knöpfe keinen Tooltip zeigen. */
const dumpHinweis = computed(() => (umgebung.dumpVerfuegbar ? '' : 'mariadb-dump wurde nicht gefunden.'));
const sqliteHinweis = computed(() => (sicherung.serverUrl ? '' : 'Es ist keine Adresse des SVWS-Servers eingestellt.'));

const dumpGesperrt = computed(() => anzahl.value === 0 || beschaeftigt.value || ohneOrdner.value || dumpHinweis.value !== '');
const sqliteGesperrt = computed(() => anzahl.value === 0 || beschaeftigt.value || ohneOrdner.value || sqliteHinweis.value !== '');
const sichernText = computed(() => (anzahl.value > 1 ? `${anzahl.value} Schemas sichern` : 'Sichern'));

function wiederherstellen(): void {
  void restore.oeffnen(
    sitzung.schemata.map((s) => s.name),
    props.auswahl,
  );
}
</script>

<template>
  <section class="karte" aria-label="Aktionen">
    <header class="aktionen-kopf">
      <h2>Aktionen</h2>
      <span class="auswahl-zahl" :class="{ 'auswahl-zahl--aktiv': anzahl > 0 }">
        {{ anzahl === 0 ? 'Links Schemas auswählen' : `${anzahl} ${anzahl === 1 ? 'Schema' : 'Schemas'} ausgewählt` }}
      </span>
    </header>

    <p v-if="ohneOrdner" class="kachel-hinweis">
      <i class="pi pi-exclamation-triangle" aria-hidden="true" />
      Es ist noch kein Sicherungsordner gewählt. Er wird oben rechts über das Zahnrad festgelegt.
    </p>

    <div class="kacheln">
      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-download kachel-symbol" aria-hidden="true" />
          <h3>SQL-Dump</h3>
        </div>
        <p class="gedaempft">Vollständige Sicherung direkt aus der MariaDB, eine Datei je Schema.</p>
        <p v-if="dumpHinweis" class="kachel-hinweis"><i class="pi pi-exclamation-triangle" aria-hidden="true" />{{ dumpHinweis }}</p>
        <div class="kachel-fuss">
          <div class="haken">
            <Checkbox v-model="sicherung.komprimieren" input-id="gzip" binary :disabled="beschaeftigt" />
            <label for="gzip">Komprimieren (gzip)</label>
          </div>
          <Button :label="sichernText" :disabled="dumpGesperrt" fluid @click="sicherung.sichern(auswahl)" />
        </div>
      </section>

      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-database kachel-symbol" aria-hidden="true" />
          <h3>SQLite-Backup</h3>
        </div>
        <p class="gedaempft">Sicherung über den SVWS-Server, der sie auch wieder einspielen kann.</p>
        <p v-if="sqliteHinweis" class="kachel-hinweis"><i class="pi pi-exclamation-triangle" aria-hidden="true" />{{ sqliteHinweis }}</p>
        <div class="kachel-fuss">
          <div class="haken">
            <Checkbox v-model="sicherung.zipArchiv" input-id="zip" binary :disabled="beschaeftigt" />
            <label for="zip">Als ZIP-Archiv speichern</label>
          </div>
          <Button :label="sichernText" :disabled="sqliteGesperrt" fluid @click="sicherung.sichern(auswahl, 'SQLite')" />
        </div>
      </section>

      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-upload kachel-symbol" aria-hidden="true" />
          <h3>Wiederherstellen</h3>
        </div>
        <p class="gedaempft">Eine Sicherung in ein neues oder vorhandenes Schema einspielen.</p>
        <div class="kachel-fuss">
          <Button label="Wiederherstellen …" severity="secondary" :disabled="beschaeftigt" fluid @click="wiederherstellen" />
        </div>
      </section>

      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-folder-open kachel-symbol" aria-hidden="true" />
          <h3>Sicherungen</h3>
        </div>
        <p class="gedaempft">Vorhandene Sicherungen ansehen, wiederherstellen oder löschen.</p>
        <div class="kachel-fuss">
          <Button
            label="Verwalten …"
            severity="secondary"
            :disabled="ohneOrdner"
            fluid
            @click="sicherungen.oeffnen(auswahl.length === 1 ? auswahl[0] : null)"
          />
        </div>
      </section>
    </div>
  </section>
</template>
