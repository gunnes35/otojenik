import { useEffect, useMemo, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import {
  REMINDER_TYPES, EXPENSE_TYPES, newId, formatDate, formatMoney, formatKm, parseNumber,
  addMonths, reminderStatus, loadData, saveData, emptyData,
  setupNotifications, scheduleFor, cancelFor,
} from './src/logic';

const C = {
  bg: '#F4F6F8', card: '#FFFFFF', text: '#1B2430', sub: '#6B7785', line: '#E3E7EC',
  primary: '#1E5EFF', late: '#D93025', soon: '#E8860C', ok: '#1E8E3E',
};

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
        <StatusBar style="dark" />
        <Main />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Main() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('ozet');
  const [carId, setCarId] = useState(null);
  const [modal, setModal] = useState(null); // {kind, value}

  useEffect(() => {
    loadData().then((d) => { setData(d); setCarId(d.cars[0]?.id ?? null); });
    setupNotifications();
  }, []);

  const update = (fn) => setData((prev) => { const next = fn(prev); saveData(next); return next; });

  if (!data) return <View style={{ flex: 1 }} />;

  const car = data.cars.find((c) => c.id === carId) || data.cars[0] || null;

  // ---- Kaydetme işlemleri ----
  const saveCar = (c) => {
    update((d) => {
      const exists = d.cars.some((x) => x.id === c.id);
      return { ...d, cars: exists ? d.cars.map((x) => (x.id === c.id ? c : x)) : [...d.cars, c] };
    });
    setCarId(c.id);
    setModal(null);
  };

  const deleteCar = (c) => {
    Alert.alert('Aracı sil', `${c.plate} ve ona ait tüm kayıtlar silinsin mi?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil', style: 'destructive', onPress: async () => {
          for (const it of data.items.filter((i) => i.carId === c.id)) await cancelFor(it);
          update((d) => ({
            cars: d.cars.filter((x) => x.id !== c.id),
            items: d.items.filter((x) => x.carId !== c.id),
            expenses: d.expenses.filter((x) => x.carId !== c.id),
          }));
          setCarId(null);
          setModal(null);
        },
      },
    ]);
  };

  const saveItem = async (item) => {
    const old = data.items.find((x) => x.id === item.id);
    if (old) await cancelFor(old);
    const notifIds = await scheduleFor(item, data.cars.find((c) => c.id === item.carId));
    const saved = { ...item, notifIds };
    update((d) => ({
      ...d,
      items: old ? d.items.map((x) => (x.id === item.id ? saved : x)) : [...d.items, saved],
    }));
    setModal(null);
  };

  const deleteItem = async (item) => {
    await cancelFor(item);
    update((d) => ({ ...d, items: d.items.filter((x) => x.id !== item.id) }));
    setModal(null);
  };

  // "Yapıldı": bir sonraki tarihi/km'yi önerip düzenleme ekranını açar
  const completeItem = (item) => {
    const t = REMINDER_TYPES[item.type] || REMINDER_TYPES.diger;
    const base = item.dueDate && new Date(item.dueDate) > new Date() ? item.dueDate : new Date().toISOString();
    setModal({
      kind: 'item',
      value: {
        ...item,
        dueDate: item.dueDate ? addMonths(base, t.months) : null,
        dueKm: item.dueKm != null && t.km ? (car?.km || 0) + t.km : item.dueKm,
      },
      note: 'Harika! Bir sonraki tarihi senin için hesapladım, kontrol edip kaydet.',
    });
  };

  const saveExpense = (e) => {
    update((d) => {
      const exists = d.expenses.some((x) => x.id === e.id);
      return { ...d, expenses: exists ? d.expenses.map((x) => (x.id === e.id ? e : x)) : [...d.expenses, e] };
    });
    // Girilen km aracın km'sinden büyükse aracı güncelle
    if (e.km && car && e.km > (car.km || 0)) {
      update((d) => ({ ...d, cars: d.cars.map((c) => (c.id === e.carId ? { ...c, km: e.km } : c)) }));
    }
    setModal(null);
  };

  const deleteExpense = (e) => {
    update((d) => ({ ...d, expenses: d.expenses.filter((x) => x.id !== e.id) }));
    setModal(null);
  };

  // ---- Araç yoksa karşılama ekranı ----
  if (!car) {
    return (
      <View style={[s.center, { padding: 28 }]}>
        <Text style={{ fontSize: 64 }}>🚗</Text>
        <Text style={s.h1}>Otojenik</Text>
        <Text style={[s.sub, { fontWeight: '700', color: C.primary }]}>Arabanın bakımlı hali</Text>
        <Text style={[s.sub, { textAlign: 'center', marginVertical: 12 }]}>
          Muayene, sigorta, kasko, MTV ve bakım tarihlerini unutma. Masraflarını tek yerde tut.
        </Text>
        <Btn title="İlk aracını ekle" onPress={() => setModal({ kind: 'car', value: null })} />
        {modal?.kind === 'car' && (
          <CarForm initial={modal.value} onSave={saveCar} onClose={() => setModal(null)} />
        )}
      </View>
    );
  }

  const carItems = data.items.filter((i) => i.carId === car.id);
  const carExpenses = data.expenses.filter((e) => e.carId === car.id);

  return (
    <View style={{ flex: 1 }}>
      {/* Üst kısım: araç seçimi */}
      <View style={s.header}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {data.cars.map((c) => (
            <Pressable key={c.id} onPress={() => setCarId(c.id)}
              style={[s.chip, c.id === car.id && s.chipOn]}>
              <Text style={[s.chipText, c.id === car.id && { color: '#fff' }]}>
                {c.plate}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {tab === 'ozet' && (
          <Summary car={car} items={carItems} expenses={carExpenses}
            onOpenItem={(it) => setModal({ kind: 'item', value: it })}
            onDone={completeItem}
            onKm={() => setModal({ kind: 'km' })}
            goTab={setTab} />
        )}
        {tab === 'hatirlatma' && (
          <Reminders car={car} items={carItems}
            onAdd={(type) => setModal({ kind: 'item', value: { type, carId: car.id } })}
            onOpen={(it) => setModal({ kind: 'item', value: it })}
            onDone={completeItem} />
        )}
        {tab === 'masraf' && (
          <Expenses expenses={carExpenses}
            onAdd={() => setModal({ kind: 'expense', value: { carId: car.id } })}
            onOpen={(e) => setModal({ kind: 'expense', value: e })} />
        )}
        {tab === 'arac' && (
          <Cars cars={data.cars}
            onAdd={() => setModal({ kind: 'car', value: null })}
            onOpen={(c) => setModal({ kind: 'car', value: c })} />
        )}
      </ScrollView>

      {/* Alt menü */}
      <View style={s.tabbar}>
        {[
          ['ozet', '🏠', 'Özet'],
          ['hatirlatma', '⏰', 'Hatırlatma'],
          ['masraf', '💸', 'Masraf'],
          ['arac', '🚗', 'Araçlar'],
        ].map(([key, icon, label]) => (
          <Pressable key={key} style={s.tab} onPress={() => setTab(key)}>
            <Text style={{ fontSize: 22, opacity: tab === key ? 1 : 0.45 }}>{icon}</Text>
            <Text style={[s.tabText, tab === key && { color: C.primary, fontWeight: '700' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {modal?.kind === 'car' && (
        <CarForm initial={modal.value} onSave={saveCar} onClose={() => setModal(null)}
          onDelete={modal.value ? () => deleteCar(modal.value) : null} />
      )}
      {modal?.kind === 'item' && (
        <ItemForm initial={modal.value} note={modal.note} car={car} onSave={saveItem}
          onClose={() => setModal(null)}
          onDelete={modal.value?.id && data.items.some((x) => x.id === modal.value.id) ? () => deleteItem(modal.value) : null} />
      )}
      {modal?.kind === 'expense' && (
        <ExpenseForm initial={modal.value} car={car} onSave={saveExpense} onClose={() => setModal(null)}
          onDelete={modal.value?.id ? () => deleteExpense(modal.value) : null} />
      )}
      {modal?.kind === 'km' && (
        <KmForm car={car} onClose={() => setModal(null)}
          onSave={(km) => { saveCar({ ...car, km }); }} />
      )}
    </View>
  );
}

// ================= EKRANLAR =================

function Summary({ car, items, expenses, onOpenItem, onDone, onKm, goTab }) {
  const sorted = useMemo(
    () => items.map((it) => ({ it, st: reminderStatus(it, car) })).sort((a, b) => a.st.score - b.st.score),
    [items, car],
  );
  const year = new Date().getFullYear();
  const yearTotal = expenses.filter((e) => new Date(e.date).getFullYear() === year)
    .reduce((t, e) => t + (e.amount || 0), 0);
  const month = new Date().getMonth();
  const monthTotal = expenses.filter((e) => {
    const d = new Date(e.date); return d.getFullYear() === year && d.getMonth() === month;
  }).reduce((t, e) => t + (e.amount || 0), 0);

  return (
    <View>
      <View style={s.card}>
        <Text style={s.h2}>{car.plate}</Text>
        <Text style={s.sub}>{[car.name, car.year].filter(Boolean).join(' · ') || 'Aracım'}</Text>
        <Pressable onPress={onKm} style={s.kmBox}>
          <Text style={s.sub}>Güncel kilometre</Text>
          <Text style={s.kmText}>{formatKm(car.km)}</Text>
          <Text style={[s.sub, { color: C.primary }]}>Güncellemek için dokun</Text>
        </Pressable>
      </View>

      <Text style={s.section}>Sıradaki işler</Text>
      {sorted.length === 0 ? (
        <View style={s.card}>
          <Text style={s.sub}>Henüz hatırlatma yok. Muayene, sigorta gibi tarihleri ekleyerek başla.</Text>
          <Btn title="Hatırlatma ekle" onPress={() => goTab('hatirlatma')} style={{ marginTop: 12 }} />
        </View>
      ) : (
        sorted.slice(0, 3).map(({ it, st }) => (
          <ReminderRow key={it.id} item={it} st={st} onPress={() => onOpenItem(it)} onDone={() => onDone(it)} />
        ))
      )}

      <Text style={s.section}>Masraflar</Text>
      <Pressable style={s.card} onPress={() => goTab('masraf')}>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.sub}>Bu ay</Text>
            <Text style={s.big}>{formatMoney(monthTotal)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.sub}>{year} toplam</Text>
            <Text style={s.big}>{formatMoney(yearTotal)}</Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

function ReminderRow({ item, st, onPress, onDone }) {
  const t = REMINDER_TYPES[item.type] || REMINDER_TYPES.diger;
  const color = C[st.level];
  return (
    <Pressable onPress={onPress} style={[s.card, s.row, { borderLeftWidth: 5, borderLeftColor: color }]}>
      <Text style={{ fontSize: 26, marginRight: 12 }}>{t.icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.itemTitle}>{item.title}</Text>
        <Text style={[s.sub, { color, fontWeight: '600' }]}>{st.text}</Text>
        {item.dueDate ? <Text style={s.sub}>{formatDate(item.dueDate)}</Text> : null}
      </View>
      <Pressable onPress={onDone} style={s.doneBtn}>
        <Text style={{ color: C.ok, fontWeight: '700' }}>✓ Yapıldı</Text>
      </Pressable>
    </Pressable>
  );
}

function Reminders({ car, items, onAdd, onOpen, onDone }) {
  const sorted = items.map((it) => ({ it, st: reminderStatus(it, car) })).sort((a, b) => a.st.score - b.st.score);
  const used = new Set(items.map((i) => i.type));
  const quick = Object.entries(REMINDER_TYPES).filter(([k]) => k !== 'diger' && !used.has(k));
  return (
    <View>
      {quick.length > 0 && (
        <>
          <Text style={s.section}>Hızlı ekle</Text>
          <View style={s.wrap}>
            {quick.map(([k, t]) => (
              <Pressable key={k} style={s.quick} onPress={() => onAdd(k)}>
                <Text>{t.icon} {t.label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Hatırlatmalarım</Text>
        <Pressable onPress={() => onAdd('diger')}><Text style={s.link}>+ Diğer</Text></Pressable>
      </View>
      {sorted.length === 0 && <Text style={s.sub}>Yukarıdan bir tür seçerek başla.</Text>}
      {sorted.map(({ it, st }) => (
        <ReminderRow key={it.id} item={it} st={st} onPress={() => onOpen(it)} onDone={() => onDone(it)} />
      ))}
    </View>
  );
}

function Expenses({ expenses, onAdd, onOpen }) {
  const year = new Date().getFullYear();
  const thisYear = expenses.filter((e) => new Date(e.date).getFullYear() === year);
  const byType = {};
  for (const e of thisYear) byType[e.category] = (byType[e.category] || 0) + (e.amount || 0);
  const total = thisYear.reduce((t, e) => t + (e.amount || 0), 0);
  const sorted = [...expenses].sort((a, b) => new Date(b.date) - new Date(a.date));

  return (
    <View>
      <Btn title="+ Masraf ekle" onPress={onAdd} />
      <Text style={s.section}>{year} yılında bu araba sana</Text>
      <View style={s.card}>
        <Text style={s.big}>{formatMoney(total)}</Text>
        <Text style={s.sub}>Ayda ortalama {formatMoney(total / (new Date().getMonth() + 1))}</Text>
        {Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
          <View key={k} style={{ marginTop: 10 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text>{EXPENSE_TYPES[k]?.icon} {EXPENSE_TYPES[k]?.label}</Text>
              <Text style={{ fontWeight: '600' }}>{formatMoney(v)}</Text>
            </View>
            <View style={s.barBg}>
              <View style={[s.bar, { width: `${total ? (v / total) * 100 : 0}%` }]} />
            </View>
          </View>
        ))}
      </View>
      <Text style={s.section}>Tüm kayıtlar</Text>
      {sorted.length === 0 && <Text style={s.sub}>Henüz masraf yok.</Text>}
      {sorted.map((e) => (
        <Pressable key={e.id} style={[s.card, s.row, { alignItems: 'center' }]} onPress={() => onOpen(e)}>
          <Text style={{ fontSize: 22, marginRight: 12 }}>{EXPENSE_TYPES[e.category]?.icon}</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.itemTitle}>{EXPENSE_TYPES[e.category]?.label}</Text>
            <Text style={s.sub}>{formatDate(e.date)}{e.note ? ` · ${e.note}` : ''}</Text>
          </View>
          <Text style={{ fontWeight: '700' }}>{formatMoney(e.amount)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Cars({ cars, onAdd, onOpen }) {
  return (
    <View>
      {cars.map((c) => (
        <Pressable key={c.id} style={s.card} onPress={() => onOpen(c)}>
          <Text style={s.h2}>{c.plate}</Text>
          <Text style={s.sub}>{[c.name, c.year, formatKm(c.km)].filter(Boolean).join(' · ')}</Text>
        </Pressable>
      ))}
      <Btn title="+ Araç ekle" onPress={onAdd} />
      <Pressable accessibilityRole="link" style={{ paddingVertical: 16, alignItems: 'center' }}
        onPress={() => Linking.openURL('https://gunnes35.github.io/gizlilik/otojenik/').catch(() => {})}>
        <Text style={s.link}>Gizlilik politikası</Text>
      </Pressable>
    </View>
  );
}

// ================= FORMLAR =================

function Sheet({ title, children, onClose }) {
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <View style={s.sheet}>
          <View style={[s.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
            <Text style={s.h2}>{title}</Text>
            <Pressable onPress={onClose}><Text style={{ fontSize: 22, color: C.sub }}>✕</Text></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, ...props }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput style={s.input} placeholderTextColor="#A0A8B2" {...props} />
    </View>
  );
}

function DateField({ label, value, onChange, optional }) {
  const open = () => {
    if (Platform.OS !== 'android') return;
    DateTimePickerAndroid.open({
      value: value ? new Date(value) : new Date(),
      mode: 'date',
      onChange: (ev, d) => { if (ev.type === 'set' && d) onChange(d.toISOString()); },
    });
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>
        <Pressable style={[s.input, { flex: 1 }]} onPress={open}>
          <Text style={{ color: value ? C.text : '#A0A8B2' }}>{value ? formatDate(value) : 'Tarih seç'}</Text>
        </Pressable>
        {optional && value ? (
          <Pressable onPress={() => onChange(null)} style={{ justifyContent: 'center', paddingHorizontal: 12 }}>
            <Text style={s.link}>Temizle</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Choice({ options, value, onChange }) {
  return (
    <View style={[s.wrap, { marginBottom: 12 }]}>
      {Object.entries(options).map(([k, t]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={[s.quick, value === k && s.chipOn]}>
          <Text style={value === k ? { color: '#fff' } : null}>{t.icon} {t.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function FormButtons({ onSave, onDelete }) {
  return (
    <View style={{ marginTop: 8 }}>
      <Btn title="Kaydet" onPress={onSave} />
      {onDelete && (
        <Pressable onPress={onDelete} style={{ padding: 14, alignItems: 'center' }}>
          <Text style={{ color: C.late, fontWeight: '600' }}>Sil</Text>
        </Pressable>
      )}
    </View>
  );
}

function CarForm({ initial, onSave, onClose, onDelete }) {
  const [plate, setPlate] = useState(initial?.plate || '');
  const [name, setName] = useState(initial?.name || '');
  const [year, setYear] = useState(initial?.year ? String(initial.year) : '');
  const [km, setKm] = useState(initial?.km ? String(initial.km) : '');
  const save = () => {
    if (!plate.trim()) return Alert.alert('Plaka gerekli', 'Lütfen plakayı yaz.');
    onSave({
      id: initial?.id || newId(),
      plate: plate.trim().toUpperCase(),
      name: name.trim(),
      year: parseNumber(year),
      km: parseNumber(km) || 0,
    });
  };
  return (
    <Sheet title={initial ? 'Aracı düzenle' : 'Yeni araç'} onClose={onClose}>
      <Field label="Plaka" value={plate} onChangeText={setPlate} placeholder="34 ABC 123" autoCapitalize="characters" />
      <Field label="Marka / model" value={name} onChangeText={setName} placeholder="Fiat Egea" />
      <Field label="Model yılı" value={year} onChangeText={setYear} placeholder="2019" keyboardType="number-pad" />
      <Field label="Güncel kilometre" value={km} onChangeText={setKm} placeholder="85000" keyboardType="number-pad" />
      <FormButtons onSave={save} onDelete={onDelete} />
    </Sheet>
  );
}

function ItemForm({ initial, note, car, onSave, onClose, onDelete }) {
  const [type, setType] = useState(initial?.type || 'diger');
  const [title, setTitle] = useState(initial?.title || REMINDER_TYPES[initial?.type]?.label || '');
  const [dueDate, setDueDate] = useState(initial?.dueDate || null);
  const [dueKm, setDueKm] = useState(initial?.dueKm != null ? String(initial.dueKm) : '');
  const kmBased = !!REMINDER_TYPES[type]?.km || type === 'diger';

  const pickType = (k) => {
    if (!title || title === REMINDER_TYPES[type]?.label) setTitle(REMINDER_TYPES[k].label);
    setType(k);
  };
  const save = () => {
    const km = parseNumber(dueKm);
    if (!dueDate && km == null) return Alert.alert('Eksik bilgi', 'Bir tarih ya da kilometre gir.');
    onSave({
      id: initial?.id || newId(),
      carId: initial?.carId || car.id,
      type, title: title.trim() || REMINDER_TYPES[type].label,
      dueDate, dueKm: km, notifIds: initial?.notifIds || [],
    });
  };
  return (
    <Sheet title={initial?.id ? 'Hatırlatma' : 'Yeni hatırlatma'} onClose={onClose}>
      {note ? <Text style={[s.sub, { color: C.ok, marginBottom: 10 }]}>{note}</Text> : null}
      <Choice options={REMINDER_TYPES} value={type} onChange={pickType} />
      <Field label="Başlık" value={title} onChangeText={setTitle} />
      <DateField label="Son tarih" value={dueDate} onChange={setDueDate} optional={kmBased} />
      {kmBased && (
        <Field label={`Hangi kilometrede? (şu an ${formatKm(car?.km)})`} value={dueKm} onChangeText={setDueKm}
          placeholder="ör. 95000" keyboardType="number-pad" />
      )}
      <Text style={[s.sub, { marginBottom: 8 }]}>Tarihten 30, 7, 1 gün önce ve o gün sabah 09:00'da bildirim gelir.</Text>
      <FormButtons onSave={save} onDelete={onDelete} />
    </Sheet>
  );
}

function ExpenseForm({ initial, car, onSave, onClose, onDelete }) {
  const [category, setCategory] = useState(initial?.category || 'yakit');
  const [amount, setAmount] = useState(initial?.amount ? String(initial.amount) : '');
  const [date, setDate] = useState(initial?.date || new Date().toISOString());
  const [km, setKm] = useState(initial?.km ? String(initial.km) : '');
  const [note, setNote] = useState(initial?.note || '');
  const save = () => {
    const a = parseNumber(amount);
    if (!a) return Alert.alert('Tutar gerekli', 'Lütfen tutarı yaz.');
    onSave({
      id: initial?.id || newId(), carId: initial?.carId || car.id,
      category, amount: a, date, km: parseNumber(km), note: note.trim(),
    });
  };
  return (
    <Sheet title={initial?.id ? 'Masraf' : 'Yeni masraf'} onClose={onClose}>
      <Choice options={EXPENSE_TYPES} value={category} onChange={setCategory} />
      <Field label="Tutar (₺)" value={amount} onChangeText={setAmount} placeholder="1500" keyboardType="decimal-pad" />
      <DateField label="Tarih" value={date} onChange={(d) => setDate(d || new Date().toISOString())} />
      <Field label="Kilometre (isteğe bağlı)" value={km} onChangeText={setKm} placeholder={String(car?.km || '')} keyboardType="number-pad" />
      <Field label="Not (isteğe bağlı)" value={note} onChangeText={setNote} placeholder="ör. Shell, 40 litre" />
      <FormButtons onSave={save} onDelete={onDelete} />
    </Sheet>
  );
}

function KmForm({ car, onSave, onClose }) {
  const [km, setKm] = useState(String(car.km || ''));
  return (
    <Sheet title="Kilometre güncelle" onClose={onClose}>
      <Field label="Güncel kilometre" value={km} onChangeText={setKm} keyboardType="number-pad" autoFocus />
      <Btn title="Kaydet" onPress={() => onSave(parseNumber(km) || 0)} />
    </Sheet>
  );
}

function Btn({ title, onPress, style }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }, style]}>
      <Text style={s.btnText}>{title}</Text>
    </Pressable>
  );
}

// ================= GÖRÜNÜM =================
const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  h1: { fontSize: 28, fontWeight: '800', color: C.text, marginTop: 8 },
  h2: { fontSize: 20, fontWeight: '700', color: C.text },
  sub: { fontSize: 14, color: C.sub },
  big: { fontSize: 22, fontWeight: '800', color: C.text, marginTop: 2 },
  section: { fontSize: 15, fontWeight: '700', color: C.sub, marginTop: 18, marginBottom: 8 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 10, elevation: 1 },
  row: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  header: { paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: C.bg, marginRight: 8 },
  chipOn: { backgroundColor: C.primary },
  chipText: { fontWeight: '700', color: C.text },
  kmBox: { marginTop: 12, padding: 12, borderRadius: 10, backgroundColor: C.bg },
  kmText: { fontSize: 26, fontWeight: '800', color: C.text },
  itemTitle: { fontSize: 16, fontWeight: '600', color: C.text },
  doneBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#E8F5EC', alignSelf: 'center' },
  quick: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  link: { color: C.primary, fontWeight: '700' },
  tabbar: { flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabText: { fontSize: 12, color: C.sub, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '90%' },
  label: { fontSize: 13, fontWeight: '600', color: C.sub, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, color: C.text, backgroundColor: '#FAFBFC' },
  btn: { backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 6 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  barBg: { height: 6, backgroundColor: C.bg, borderRadius: 3, marginTop: 4 },
  bar: { height: 6, backgroundColor: C.primary, borderRadius: 3 },
});
