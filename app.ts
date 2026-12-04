import { appOnLaunch } from './services/auth';
declare const App: any;
App({
  onLaunch() { appOnLaunch(); },
});
