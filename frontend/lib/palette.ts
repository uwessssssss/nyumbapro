/**
 * One palette for every chart, so a colour means the same thing on every
 * screen: rent is always teal, water always sky, Till always green.
 */
export const CHARGE_COLOR: Record<string, string> = {
  Rent: "#14B8A6",
  ServiceCharge: "#6366F1", "Service charge": "#6366F1",
  Water: "#0EA5E9",
  Penalty: "#F43F5E", "Late penalty": "#F43F5E",
  Deposit: "#F59E0B",
};

export const CHANNEL_COLOR: Record<string, string> = {
  "Cash": "#0F172A",
  "M-Pesa": "#16A34A", "M-Pesa Till": "#16A34A", "M-Pesa Paybill": "#15803D",
  "M-Pesa Agent": "#22C55E", "M-Pesa Send": "#86EFAC",
  "Bank": "#0284C7", "Cheque": "#6366F1",
};

const FALLBACK = ["#14B8A6", "#6366F1", "#0EA5E9", "#F59E0B", "#F43F5E", "#8B5CF6", "#64748B"];
export const colorFor = (map: Record<string, string>, key: string, i = 0) => map[key] ?? FALLBACK[i % FALLBACK.length];
