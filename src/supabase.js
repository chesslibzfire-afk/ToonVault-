import { createClient } from "@supabase/supabase-js";

// Unlike a typical Supabase setup, credentials here are supplied at
// RUNTIME (pasted into the app's Account screen and saved to storage),
// not baked in at build time via .env. That's a deliberate choice: this
// app is built and deployed without a local dev machine in the loop, so
// there's no reliable place to keep a .env file. The anon/public key is
// safe to handle this way — it's designed to be public, unlike a
// service-role key, which should never appear in client code at all.

let client = null;
let configuredUrl = null;
let configuredKey = null;

export function configureSupabase(url, anonKey) {
  if (!url || !anonKey) {
    client = null;
    configuredUrl = null;
    configuredKey = null;
    return null;
  }
  if (client && configuredUrl === url && configuredKey === anonKey) return client;
  client = createClient(url, anonKey);
  configuredUrl = url;
  configuredKey = anonKey;
  return client;
}

export function isConfigured() {
  return Boolean(client);
}

export async function signUpWithEmail(email, password) {
  if (!client) throw new Error("Account isn't connected yet.");
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email, password) {
  if (!client) throw new Error("Account isn't connected yet.");
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  if (!client) return;
  await client.auth.signOut();
}

export function onAuthChange(callback) {
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(session ? session.user : null);
  });
  return () => data.subscription.unsubscribe();
}

export async function getCurrentUser() {
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data ? data.user : null;
}

