const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
export const formatDate = (iso: string | null | undefined) => (iso ? date.format(new Date(iso)) : "Not available");
export const formatDateTime = (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "Not available");
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
