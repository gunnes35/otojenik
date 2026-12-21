// Uygulamanın "beyni": veri kaydetme, tarih hesapları ve bildirimler.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const STORAGE_KEY = 'aracDefteri.v1';

// ---------- Hatırlatma türleri ----------
// next: "Yapıldı" denince bir sonraki tarih kaç ay sonra olsun / kaç km sonra
export const REMINDER_TYPES = {
  muayene: { label: 'Araç muayenesi', icon: '🔧', months: 24 },
  trafik: { label: 'Trafik sigortası', icon: '🛡️', months: 12 },
  kasko: { label: 'Kasko', icon: '🚗', months: 12 },
  mtv: { label: 'MTV taksiti', icon: '🏛️', months: 6 },
  yag: { label: 'Yağ / periyodik bakım', icon: '🛢️', months: 12, km: 10000 },
  lastik: { label: 'Lastik değişimi (yaz/kış)', icon: '🛞', months: 6 },
  diger: { label: 'Diğer', icon: '📌', months: 12 },
};

export const EXPENSE_TYPES = {
  yakit: { label: 'Yakıt', icon: '⛽' },
  bakim: { label: 'Bakım / tamir', icon: '🔧' },
  sigorta: { label: 'Sigorta / kasko', icon: '🛡️' },
  vergi: { label: 'MTV / harç', icon: '🏛️' },
  lastik: { label: 'Lastik', icon: '🛞' },
  otopark: { label: 'Otopark / köprü / otoyol', icon: '🅿️' },
  ceza: { label: 'Ceza', icon: '🚨' },
  diger: { label: 'Diğer', icon: '📌' },
};

// ---------- Yardımcılar ----------
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const pad = (n) => String(n).padStart(2, '0');
export const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
};

export const formatMoney = (n) => {
  const s = Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${s} ₺`;
};

export const formatKm = (n) =>
  Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' km';

export const parseNumber = (text) => {
  let str = String(text || '').trim();
  // "1500.50" gibi tek noktalı ve noktadan sonra 1-2 rakam varsa ondalık say
  if (!str.includes(',') && /^\d+\.\d{1,2}$/.test(str)) str = str.replace('.', ',');
  const clean = str.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = parseFloat(clean);
  return Number.isFinite(n) ? n : null;
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const daysUntil = (iso) => {
  if (!iso) return null;
  const ms = startOfDay(new Date(iso)) - startOfDay(new Date());
  return Math.round(ms / 86400000);
};

export const addMonths = (iso, months) => {
  const d = new Date(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d.toISOString();
};

// Bir hatırlatmanın durumu: kaç gün / km kaldı, ne kadar acil
export function reminderStatus(item, car) {
  const days = daysUntil(item.dueDate);
  const kmLeft = item.dueKm != null && car ? item.dueKm - (car.km || 0) : null;

  const parts = [];
  let level = 'ok'; // ok | soon | late
  if (days != null) {
    if (days < 0) { parts.push(`${-days} gün geçti`); level = 'late'; }
    else if (days === 0) { parts.push('Bugün'); level = 'late'; }
    else { parts.push(`${days} gün kaldı`); if (days <= 30) level = 'soon'; }
  }
  if (kmLeft != null) {
    if (kmLeft <= 0) { parts.push(`${formatKm(-kmLeft)} geçti`); level = 'late'; }
    else {
      parts.push(`${formatKm(kmLeft)} kaldı`);
      if (kmLeft <= 1000 && level === 'ok') level = 'soon';
    }
  }
  // Sıralama puanı: en acil en üstte
  const score = Math.min(days ?? 99999, kmLeft != null ? kmLeft / 50 : 99999);
  return { text: parts.join(' · ') || 'Tarih yok', level, score };
}

// ---------- Kaydetme ----------
export const emptyData = { cars: [], items: [], expenses: [] };

export async function loadData() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? { ...emptyData, ...JSON.parse(raw) } : emptyData;
  } catch {
    return emptyData;
  }
}

export async function saveData(data) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

// ---------- Bildirimler ----------
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function setupNotifications() {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('hatirlatma', {
        name: 'Hatırlatmalar',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted) await Notifications.requestPermissionsAsync();
  } catch {}
}

// Tarihten 30, 7, 1 gün önce ve günün kendisinde sabah 09:00'da bildirim kurar.
export async function scheduleFor(item, car) {
  const ids = [];
  if (!item.dueDate) return ids;
  const type = REMINDER_TYPES[item.type] || REMINDER_TYPES.diger;
  const due = new Date(item.dueDate);
  const plate = car?.plate ? ` (${car.plate})` : '';
  for (const before of [30, 7, 1, 0]) {
    const when = new Date(due.getFullYear(), due.getMonth(), due.getDate() - before, 9, 0, 0);
    if (when <= new Date()) continue;
    const body =
      before === 0 ? `${item.title}${plate} bugün!` :
      before === 1 ? `${item.title}${plate} yarın.` :
      `${item.title}${plate} için ${before} gün kaldı.`;
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: { title: `${type.icon} Araç Defteri`, body },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: when,
          channelId: 'hatirlatma',
        },
      });
      ids.push(id);
    } catch {}
  }
  return ids;
}

export async function cancelFor(item) {
  for (const id of item.notifIds || []) {
    try { await Notifications.cancelScheduledNotificationAsync(id); } catch {}
  }
}
