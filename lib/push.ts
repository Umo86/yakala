import { db } from "../app/account";
/**
 * Phone and browser alerts. This is the only place that touches Web Push, so a
 * native Capacitor plugin can replace it later.
 */
export type AlertState = "on" | "off" | "blocked" | "install" | "none";
const registration = () => navigator.serviceWorker?.getRegistration();
export async function alertState(): Promise<AlertState> {
  const apple = /iPhone|iPad/.test(navigator.userAgent);
  if (!("PushManager" in window) || !("Notification" in window))
    // iPhones only allow alerts once the app is on the home screen.
    return apple ? "install" : "none";
  if (Notification.permission === "denied") return "blocked";
  const found = await (await registration())?.pushManager.getSubscription();
  return found && Notification.permission === "granted" ? "on" : "off";
}
export async function turnOn(key: string): Promise<AlertState> {
  // Must come first: browsers only ask straight after a tap.
  if ((await Notification.requestPermission()) !== "granted")
    return alertState();
  const push = (await registration())!.pushManager;
  const subscription =
    (await push.getSubscription()) ||
    (await push.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    }));
  const { error } = await db!.rpc("add_device", {
    endpoint: subscription.endpoint,
  });
  if (error) {
    await subscription.unsubscribe();
    throw error;
  }
  return "on";
}
export async function turnOff() {
  const found = await (await registration())?.pushManager?.getSubscription();
  if (!found) return;
  await db!.rpc("drop_device", { endpoint: found.endpoint });
  await found.unsubscribe();
}
/** Re-sends the address on start-up, because browsers change it now and then. */
export async function renew() {
  if ((await alertState()) !== "on") return;
  const found = await (await registration())!.pushManager.getSubscription();
  if (found) await db!.rpc("add_device", { endpoint: found.endpoint });
}
