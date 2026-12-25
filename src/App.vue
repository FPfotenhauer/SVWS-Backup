<script setup lang="ts">
import { onMounted } from 'vue';
import { useUmgebungStore } from '@/stores/umgebung';

const umgebung = useUmgebungStore();
onMounted(() => void umgebung.laden());
</script>

<template>
  <main class="seite">
    <h1>SVWS Backup</h1>
    <p class="untertitel">Sicherung und Wiederherstellung von SVWS-Schemas</p>

    <p v-if="!umgebung.geladen">Wird geladen …</p>

    <p v-else-if="!umgebung.inElectron" class="hinweis hinweis--fehler">
      Diese Anwendung läuft nur als Desktop-App (Electron). Im Browser stehen keine Datenbankfunktionen zur Verfügung.
    </p>

    <section v-else class="karte">
      <h2>Umgebung</h2>
      <dl>
        <dt>Version</dt>
        <dd>{{ umgebung.info?.version }}</dd>
        <dt>mariadb-dump</dt>
        <dd :class="umgebung.dumpVerfuegbar ? 'ok' : 'fehlt'">
          {{ umgebung.werkzeuge?.dump ?? 'nicht gefunden – bitte den MariaDB-Client installieren' }}
        </dd>
        <dt>mariadb (Restore)</dt>
        <dd :class="umgebung.clientVerfuegbar ? 'ok' : 'fehlt'">
          {{ umgebung.werkzeuge?.client ?? 'nicht gefunden – bitte den MariaDB-Client installieren' }}
        </dd>
      </dl>
      <p class="hinweis">Anmeldung, Sicherung und Wiederherstellung folgen (ADR 0003, 0004, 0008).</p>
    </section>
  </main>
</template>
