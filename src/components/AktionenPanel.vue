<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import { useMehrfachRestoreStore } from '@/stores/mehrfachRestore';
import { useRestoreStore } from '@/stores/restore';
import { useSchemaverwaltungStore } from '@/stores/schemaverwaltung';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { useUmgebungStore } from '@/stores/umgebung';
import GeloeschteDialog from '@/components/GeloeschteDialog.vue';
import { geloeschteSchemas } from '@/utils/schemaUebersicht';

/** Namen der links ausgewählten Schemas. */
const props = defineProps<{ auswahl: string[] }>();

const sicherung = useSicherungStore();
const restore = useRestoreStore();
const mehrfachRestore = useMehrfachRestoreStore();
const sicherungen = useSicherungenStore();
const sitzung = useSitzungStore();
const umgebung = useUmgebungStore();
const verwaltung = useSchemaverwaltungStore();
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

const geloeschteOffen = ref(false);
/** Verglichen wird mit allen Schemas der Datenbank, auch den ausgeblendeten. Ohne Schemaliste wäre alles „gelöscht“. */
const geloeschte = computed(() =>
  sitzung.fehler === null
    ? geloeschteSchemas(
        sicherungen.liste,
        sitzung.schemata.map((s) => s.name),
      )
    : [],
);

function wiederherstellen(): void {
  // Mehrere Schemas: jedes aus seinem Ordner, zu einem gemeinsamen Stand (ADR 0014).
  if (props.auswahl.length > 1) {
    void mehrfachRestore.oeffnen(props.auswahl);
    return;
  }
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
          <Button :label="anzahl > 1 ? `${anzahl} Schemas wiederherstellen …` : 'Wiederherstellen …'" severity="secondary" :disabled="beschaeftigt" fluid @click="wiederherstellen" />
          <Button
            :label="geloeschte.length > 0 ? `Gelöschtes Schema … (${geloeschte.length})` : 'Keine gelöschten Schemas'"
            severity="secondary"
            :disabled="beschaeftigt || geloeschte.length === 0"
            fluid
            @click="geloeschteOffen = true"
          />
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

      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-plus kachel-symbol" aria-hidden="true" />
          <h3>Neues Schema anlegen</h3>
        </div>
        <p class="gedaempft">Leer mit Schulnummer, aus einem SQLite-Backup oder aus einem MariaDB-Dump.</p>
        <p v-if="sqliteHinweis" class="kachel-hinweis"><i class="pi pi-exclamation-triangle" aria-hidden="true" />{{ sqliteHinweis }}</p>
        <div class="kachel-fuss">
          <Button label="Anlegen …" severity="secondary" :disabled="beschaeftigt || sqliteHinweis !== ''" fluid @click="verwaltung.anlegenOeffnen()" />
        </div>
      </section>

      <section class="kachel">
        <div class="kachel-kopf">
          <i class="pi pi-trash kachel-symbol kachel-symbol--gefahr" aria-hidden="true" />
          <h3>Schema löschen</h3>
        </div>
        <p class="gedaempft">Ein Schema aus der Datenbank entfernen. Seine Sicherungen bleiben erhalten.</p>
        <p v-if="anzahl > 1" class="gedaempft">Bitte links genau ein Schema auswählen.</p>
        <div class="kachel-fuss">
          <Button label="Löschen …" severity="danger" outlined :disabled="beschaeftigt || anzahl !== 1" fluid @click="verwaltung.loeschenOeffnen(auswahl[0])" />
        </div>
      </section>
    </div>

    <GeloeschteDialog v-model:offen="geloeschteOffen" :schemas="geloeschte" />
  </section>
</template>
