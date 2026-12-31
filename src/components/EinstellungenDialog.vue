<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import Checkbox from 'primevue/checkbox';
import RadioButton from 'primevue/radiobutton';
import { ladeGemerkteVerbindung, useSitzungStore } from '@/stores/sitzung';
import type { DatenbankTls } from '@/types/bridge';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore } from '@/stores/sicherungen';
import { useUmgebungStore } from '@/stores/umgebung';

const umgebung = useUmgebungStore();
const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sitzung = useSitzungStore();
const sicherungen = useSicherungenStore();

/**
 * Die Sitzung hängt an Server und TLS-Einstellung, die beim Anmelden galten. Ändern sich diese, wird abgemeldet,
 * damit die nächste Anmeldung die neuen Werte nutzt – ohne Neustart der App.
 */
async function abmeldenWegenAenderung(): Promise<void> {
  if (!sitzung.angemeldet || beschaeftigt.value) return;
  sicherung.zuruecksetzen();
  restore.schliessen();
  restore.rueckfragenVerwerfen();
  sicherungen.schliessen();
  await sitzung.abmelden();
}

const sichtbar = computed({
  get: () => umgebung.einstellungenOffen,
  set: (wert: boolean) => (umgebung.einstellungenOffen = wert),
});
/** Solange ein Vorgang läuft, bleibt der Ordner fest. */
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);

// Host und Port der MariaDB: werden beim Verlassen des Feldes gespeichert und belegen die Anmeldemaske vor.
const dbHost = ref('');
const dbPort = ref<number | null>(null);
const dbServerFehler = ref<string | null>(null);
/** Solange nichts gespeichert ist, gilt die Verbindung der letzten Anmeldung. */
const dbServer = computed(() => sicherung.datenbankServer ?? ladeGemerkteVerbindung());
const dbServerGeaendert = computed(() => dbHost.value.trim() !== dbServer.value.host || dbPort.value !== dbServer.value.port);
function dbServerZeigen(): void {
  dbHost.value = dbServer.value.host;
  dbPort.value = dbServer.value.port;
}
async function dbServerSpeichern(): Promise<void> {
  if (!dbServerGeaendert.value) {
    dbServerFehler.value = null;
    return;
  }
  dbServerFehler.value = await sicherung.datenbankServerSetzen({ host: dbHost.value, port: dbPort.value ?? 0 });
  // Der Hauptprozess normalisiert die Eingabe (z. B. eine eingefügte URL).
  if (dbServerFehler.value === null) {
    dbServerZeigen();
    await abmeldenWegenAenderung();
  }
}

// TLS zur MariaDB: wird sofort gespeichert und gilt ab der nächsten Anmeldung.
const dbModus = computed({
  get: () => sicherung.datenbankTls.modus,
  set: (modus: DatenbankTls['modus']) => void dbSpeichern({ ...sicherung.datenbankTls, modus }),
});
const dbZertifikat = computed({
  get: () => sicherung.datenbankTls.zertifikatVertrauen,
  set: (wert: boolean) => void dbSpeichern({ ...sicherung.datenbankTls, zertifikatVertrauen: wert }),
});
const dbFehler = ref<string | null>(null);
async function dbSpeichern(einstellung: DatenbankTls): Promise<void> {
  dbFehler.value = await sicherung.datenbankTlsSetzen(einstellung);
  if (dbFehler.value === null) await abmeldenWegenAenderung();
}

// MariaDB-Programme: automatische Suche, sonst manuell gewählter Ordner.
const werkzeugFehler = ref<string | null>(null);
async function verzeichnisWaehlen(): Promise<void> {
  werkzeugFehler.value = await umgebung.verzeichnisWaehlen();
}
async function verzeichnisZuruecksetzen(): Promise<void> {
  werkzeugFehler.value = await umgebung.verzeichnisZuruecksetzen();
}

// Serveradresse (SQLite-Sicherung): wird mit „Speichern“ übernommen.
const adresse = ref('');
const freigabe = ref(false);
const serverFehler = ref<string | null>(null);
const serverGespeichert = ref(false);
watch(
  sichtbar,
  (offen) => {
    // Beim Schließen nichts verlieren: ungespeicherte Änderungen werden übernommen.
    if (!offen) {
      if (serverGeaendert.value && !beschaeftigt.value) void serverSpeichern();
      if (!beschaeftigt.value) void dbServerSpeichern();
      return;
    }
    dbServerZeigen();
    dbServerFehler.value = null;
    adresse.value = sicherung.serverUrl ?? '';
    freigabe.value = sicherung.selbstsigniert;
    serverFehler.value = null;
    serverGespeichert.value = false;
  },
  { immediate: false },
);

const serverGeaendert = computed(
  () => adresse.value.trim() !== (sicherung.serverUrl ?? '') || freigabe.value !== sicherung.selbstsigniert,
);
const ohneVerschluesselung = computed(() => /^http:\/\//i.test(adresse.value.trim()) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(adresse.value.trim()));
/** Führt `aktion` aus, nachdem das v-model aktualisiert ist. */
function nach(aktion: () => Promise<void>): void {
  void nextTick(aktion);
}
async function serverSpeichern(): Promise<void> {
  serverGespeichert.value = false;
  serverFehler.value = await sicherung.serverSetzen(adresse.value, freigabe.value);
  if (serverFehler.value === null) {
    adresse.value = sicherung.serverUrl ?? '';
    serverGespeichert.value = true;
    // Mit neuer Adresse oder Zertifikatsfreigabe die Liste der SVWS-Schemas neu abfragen.
    if (sitzung.angemeldet) void sitzung.svwsSchemataLaden();
  }
}
</script>

<template>
  <Dialog v-model:visible="sichtbar" modal header="Einstellungen" :style="{ width: '68rem' }" :breakpoints="{ '1040px': '94vw' }">
    <div class="einstellungen">
      <section class="einstellung einstellung--breit">
        <h3>Sicherungsordner</h3>
        <p class="gedaempft">
          Ein Ordner für die gesamte App: Hier werden Sicherungen abgelegt, und beim Wiederherstellen werden die
          Sicherungen aus diesem Ordner angeboten.
        </p>
        <div class="zeile">
          <span class="ordner auswaehlbar" :title="sicherung.zielordner ?? ''">
            <i class="pi pi-folder" aria-hidden="true" />
            {{ sicherung.zielordner ?? 'Noch kein Ordner gewählt' }}
          </span>
          <Button
            label="Ordner wählen …"
            icon="pi pi-folder-open"
            severity="secondary"
            outlined
            :disabled="beschaeftigt"
            @click="sicherung.zielordnerWaehlen()"
          />
        </div>
        <Message v-if="sicherung.zielordner === null" severity="warn" :closable="false">
          Ohne Sicherungsordner kann nicht gesichert werden.
        </Message>
        <Message v-else-if="sicherung.voreinstellung" severity="info" :closable="false">
          Voreinstellung der Entwicklungsumgebung (<code>SVWS_BACKUP_PATH</code> in der <code>.env</code>). Eine Wahl hier
          ersetzt sie.
        </Message>
      </section>

      <section class="einstellung">
        <h3>MariaDB</h3>
        <p class="gedaempft">Adresse und Port der Datenbank. Gilt für Anmeldung, Dump und Wiederherstellen.</p>
        <div class="adresse-port">
          <div class="feld">
            <label for="db-host">Adresse (Host oder URL)</label>
            <InputText
              id="db-host"
              v-model="dbHost"
              placeholder="localhost"
              spellcheck="false"
              autocomplete="off"
              :disabled="beschaeftigt"
              :invalid="dbServerFehler !== null"
              fluid
              @keyup.enter="dbServerSpeichern"
              @blur="dbServerSpeichern"
            />
          </div>
          <div class="feld">
            <label for="db-port">Port</label>
            <InputNumber
              v-model="dbPort"
              input-id="db-port"
              :use-grouping="false"
              :min="1"
              :max="65535"
              placeholder="3306"
              :disabled="beschaeftigt"
              :invalid="dbServerFehler !== null"
              fluid
              @input="(e) => (dbPort = typeof e.value === 'number' ? e.value : null)"
              @blur="nach(dbServerSpeichern)"
            />
          </div>
        </div>
        <Message v-if="dbServerFehler" severity="error" :closable="false" role="alert">{{ dbServerFehler }}</Message>
        <h4>Verschlüsselung (TLS)</h4>
        <div class="haken">
          <RadioButton v-model="dbModus" input-id="tls-auto" name="tls" value="auto" :disabled="beschaeftigt" />
          <label for="tls-auto">Automatisch: lokal ohne TLS, andere Hosts mit TLS</label>
        </div>
        <div class="haken">
          <RadioButton v-model="dbModus" input-id="tls-ein" name="tls" value="ein" :disabled="beschaeftigt" />
          <label for="tls-ein">Immer mit TLS (auch auf localhost)</label>
        </div>
        <div class="haken">
          <RadioButton v-model="dbModus" input-id="tls-aus" name="tls" value="aus" :disabled="beschaeftigt" />
          <label for="tls-aus">Nie TLS (unverschlüsselt)</label>
        </div>
        <div class="haken">
          <Checkbox v-model="dbZertifikat" input-id="db-zertifikat" binary :disabled="beschaeftigt || dbModus === 'aus'" />
          <label for="db-zertifikat">Selbst signiertes Zertifikat der Datenbank akzeptieren</label>
        </div>
        <Message v-if="dbFehler" severity="error" :closable="false" role="alert">{{ dbFehler }}</Message>
        <Message v-if="dbModus === 'aus'" severity="warn" :closable="false">
          Ohne TLS laufen Daten und Anmeldung unverschlüsselt über das Netz. Für entfernte Server nicht empfohlen.
        </Message>
        <Message v-if="dbZertifikat && dbModus !== 'aus'" severity="warn" :closable="false">
          Die Echtheit des Datenbankservers wird dann nicht geprüft.
        </Message>
        <Message v-if="sitzung.verbindung" severity="info" :closable="false">
          Eine Änderung von Adresse, Port oder TLS meldet Sie ab. Melden Sie sich danach neu an.
        </Message>
      </section>

      <section class="einstellung">
        <h3>SVWS-Server</h3>
        <p class="gedaempft">
          Adresse des SVWS-Servers. Die SQLite-Sicherung wird dort über die API erzeugt; angemeldet wird mit dem
          MariaDB-Benutzer dieser Sitzung.
        </p>
        <div class="feld">
          <label for="server-adresse">Adresse (URL)</label>
          <InputText
            id="server-adresse"
            v-model="adresse"
            placeholder="https://svws.example.de:8443"
            spellcheck="false"
            autocomplete="off"
            :disabled="beschaeftigt"
            :invalid="serverFehler !== null"
            fluid
            @keyup.enter="serverSpeichern"
            @blur="serverGeaendert && serverSpeichern()"
          />
        </div>
        <div class="haken">
          <Checkbox
            v-model="freigabe"
            input-id="selbstsigniert"
            binary
            :disabled="beschaeftigt"
            @update:model-value="nach(serverSpeichern)"
          />
          <label for="selbstsigniert">Selbst signiertes Zertifikat dieses Servers akzeptieren</label>
        </div>
        <Message v-if="serverFehler" severity="error" :closable="false" role="alert">{{ serverFehler }}</Message>
        <Message v-else-if="serverGespeichert" severity="success" :closable="false">Gespeichert.</Message>
        <Message v-if="ohneVerschluesselung" severity="warn" :closable="false">
          Unverschlüsselte Verbindung (http): Benutzer und Kennwort gehen im Klartext über das Netz.
        </Message>
        <Message v-if="freigabe" severity="warn" :closable="false">
          Die Echtheit des Servers wird dann nicht geprüft. Nur für Server im eigenen Netz verwenden; die Freigabe gilt
          nur für genau diese Adresse.
        </Message>
        <Message v-if="sicherung.serverVoreinstellung" severity="info" :closable="false">
          Voreinstellung der Entwicklungsumgebung (<code>VITE_SVWS_URL</code> in der <code>.env</code>).
        </Message>
      </section>

      <section class="einstellung einstellung--breit">
        <h3>MariaDB-Programme</h3>
        <p class="gedaempft">Werden im <code>PATH</code> und an den üblichen Orten gesucht und müssen installiert sein. Wurden sie nicht gefunden, kann der Ordner manuell gewählt werden.</p>
        <dl class="werkzeuge">
          <dt>mariadb-dump</dt>
          <dd :class="umgebung.dumpVerfuegbar ? 'auswaehlbar' : 'fehlt'">
            {{ umgebung.werkzeuge?.dump ?? 'nicht gefunden' }}
          </dd>
          <dt>mariadb</dt>
          <dd :class="umgebung.clientVerfuegbar ? 'auswaehlbar' : 'fehlt'">
            {{ umgebung.werkzeuge?.client ?? 'nicht gefunden' }}
          </dd>
        </dl>
        <Message v-if="!umgebung.dumpVerfuegbar || !umgebung.clientVerfuegbar" severity="warn" :closable="false">
          Nicht alle Programme gefunden. Wählen Sie den Ordner <code>bin</code> der MariaDB-Installation von Hand.
        </Message>
        <div v-if="umgebung.werkzeuge?.verzeichnis" class="zeile">
          <span class="ordner auswaehlbar" :title="umgebung.werkzeuge.verzeichnis">
            <i class="pi pi-folder" aria-hidden="true" />
            {{ umgebung.werkzeuge.verzeichnis }}
          </span>
          <Button label="Automatisch suchen" icon="pi pi-undo" severity="secondary" text :disabled="beschaeftigt" @click="verzeichnisZuruecksetzen" />
        </div>
        <div class="zeile">
          <Button
            label="Ordner manuell wählen …"
            icon="pi pi-folder-open"
            severity="secondary"
            outlined
            :disabled="beschaeftigt"
            @click="verzeichnisWaehlen"
          />
        </div>
        <Message v-if="werkzeugFehler" severity="error" :closable="false" role="alert">{{ werkzeugFehler }}</Message>
      </section>
    </div>

    <template #footer>
      <Button label="Schließen" icon="pi pi-check" @click="sichtbar = false" />
    </template>
  </Dialog>
</template>
