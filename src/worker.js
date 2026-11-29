import { createApp } from './api.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return createApp(async () => env.DB, () => env)(request);
    }
    return env.ASSETS.fetch(request);
  },
};
