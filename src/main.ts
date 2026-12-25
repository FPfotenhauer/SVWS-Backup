import { createApp } from 'vue';
import { createPinia } from 'pinia';
import 'primeicons/primeicons.css';
// Design-System der SVWS-Apps (ADR 0009) – nach den Icons, damit die eigenen Regeln Vorrang haben.
import './styles/theme.css';
import App from './App.vue';
import { installPrimeVue } from './plugins/primevue';

const app = createApp(App);
app.use(createPinia());
installPrimeVue(app);
app.mount('#app');
