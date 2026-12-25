<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, watch } from 'vue';
import Button from 'primevue/button';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import { ladeGemerkteVerbindung, useSitzungStore } from '@/stores/sitzung';
import { useSicherungStore } from '@/stores/sicherung';

const sitzung = useSitzungStore();
const sicherung = useSicherungStore();
const gemerkt = ladeGemerkteVerbindung();

const formular = reactive({
  host: gemerkt.host,
  port: gemerkt.port,
  benutzer: gemerkt.benutzer,
  kennwort: '',
});

// Der Datenbankserver aus den Einstellungen geht vor, auch wenn er bei offener Anmeldemaske geändert wird.
watch(
  () => sicherung.datenbankServer,
  (server) => {
    if (server) Object.assign(formular, { host: server.host, port: server.port });
  },
  { immediate: true },
);

const absendbar = computed(
  () => formular.host.trim() !== '' && formular.benutzer.trim() !== '' && !sitzung.beschaeftigt,
);

async function absenden(): Promise<void> {
  await sitzung.anmelden({ ...formular, port: Number(formular.port) });
  // Das Kennwort wird in jedem Fall aus der Maske genommen.
  formular.kennwort = '';
}

onBeforeUnmount(() => {
  formular.kennwort = '';
});
</script>

<template>
  <form class="karte formular" autocomplete="off" @submit.prevent="absenden">
    <h2>Anmeldung an der MariaDB</h2>

    <div class="feld feld--host">
      <label for="host">Host</label>
      <InputText id="host" v-model="formular.host" spellcheck="false" fluid />
    </div>
    <div class="feld feld--port">
      <label for="port">Port</label>
      <InputNumber id="port" v-model="formular.port" :use-grouping="false" :min="1" :max="65535" fluid />
    </div>
    <div class="feld feld--voll">
      <label for="benutzer">Benutzer</label>
      <InputText id="benutzer" v-model="formular.benutzer" spellcheck="false" autocomplete="off" fluid />
    </div>
    <div class="feld feld--voll">
      <label for="kennwort">Kennwort</label>
      <Password
        v-model="formular.kennwort"
        input-id="kennwort"
        :feedback="false"
        toggle-mask
        autocomplete="new-password"
        fluid
      />
    </div>

    <Message v-if="sitzung.fehler" class="feld--voll" severity="error" :closable="false" role="alert">
      {{ sitzung.fehler }}
    </Message>

    <div class="feld--voll aktionen">
      <Button
        type="submit"
        :label="sitzung.beschaeftigt ? 'Verbinde …' : 'Anmelden'"
        icon="pi pi-sign-in"
        :loading="sitzung.beschaeftigt"
        :disabled="!absendbar"
      />
    </div>
  </form>
</template>
