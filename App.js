import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Image, Modal, Platform, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, useColorScheme, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Picker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { extractTextFromImage, isSupported } from 'expo-text-extractor';
import { readReminderPermission, reconcileReminders } from './reminders';
import {
  blankTask, dateKey, draftFromText, formatDue, isOverdue, makeId, monthDays, parseDate, reminderDate, validateTask,
} from './planner.mjs';
import { parseSavedPlanner } from './planner-storage.mjs';

const storageKey = 'snapremind.planner.v1';
const reminderOptions = [[null, 'None'], [0, 'At deadline'], [60, '1 hour before'], [1440, '1 day before']];
const tabs = [
  ['Today', 'home-outline'], ['Upcoming', 'calendar-outline'],
  ['Tasks', 'list-outline'], ['Subjects', 'book-outline'],
];
const palettes = {
  light: { bg: '#f5f6fb', panel: '#ffffff', text: '#202438', muted: '#596782', border: '#dce1ee',
    accent: '#5545de', onAccent: '#fff', selected: '#ebe8fd', danger: '#a52726', overdue: '#feefed', subject: '#006c68' },
  dark: { bg: '#11131c', panel: '#191d29', text: '#f0f1fb', muted: '#b0b8cd', border: '#363e52',
    accent: '#b7a7ff', onAccent: '#20183c', selected: '#302748', danger: '#ffb0a9', overdue: '#3a2227', subject: '#81e2d8' },
};

export default function App() {
  return <SafeAreaProvider><Planner /></SafeAreaProvider>;
}

function Planner() {
  const systemTheme = useColorScheme();
  const [data, setData] = useState(null);
  const [reminderSnapshot, setReminderSnapshot] = useState(null);
  const currentData = useRef(null);
  const writeQueue = useRef(Promise.resolve());
  const reminderQueue = useRef(Promise.resolve());
  const mounted = useRef(false);
  const loaded = data !== null;
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState('Today');
  const [screen, setScreen] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState(blankTask);
  const [photo, setPhoto] = useState(null);
  const [captureError, setCaptureError] = useState('');
  const [viewImage, setViewImage] = useState(null);
  const [subjectForm, setSubjectForm] = useState(null);
  const [filter, setFilter] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState(() => dateKey(new Date()));
  const [month, setMonth] = useState(() => parseDate(dateKey(new Date()).slice(0, 7) + '-01'));
  const saving = useRef(false);
  const picking = useRef(false);
  const reading = useRef(false);
  const [extracting, setExtracting] = useState(false);

  useEffect(() => {
    if (!screen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  async function load() {
    setLoadError(false);
    try {
      const saved = await AsyncStorage.getItem(storageKey);
      if (!mounted.current || currentData.current) return;
      const next = parseSavedPlanner(saved);
      currentData.current = next;
      setData(next);
      queueReminderSync();
    } catch {
      if (mounted.current && !currentData.current) setLoadError(true);
    }
  }

  useEffect(() => {
    mounted.current = true;
    load();
    const interval = setInterval(() => setNow(new Date()), 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(new Date());
        setReminderSnapshot(null);
        queueReminderSync();
      }
    });
    return () => {
      mounted.current = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !loaded) return;
    let mounted = true;
    Picker.getPendingResultAsync().then((result) => {
      if (!mounted || !result || picking.current) return;
      if ('code' in result) {
        setCaptureError('Android could not restore the selected image. Choose it again.');
        setScreen('capture');
      } else if (!result.canceled && result.assets[0]) {
        setPhoto(result.assets[0]);
        setScreen('capture');
      }
    }).catch(() => {
      if (mounted && !picking.current) {
        setCaptureError('Could not recover the selected image. Choose it again.');
        setScreen('capture');
      }
    });
    return () => { mounted = false; };
  }, [loaded]);

  function queueReminderSync({ taskId, requestPermission = false } = {}) {
    // Read the latest committed tasks when this job starts, including after a permission dialog.
    reminderQueue.current = reminderQueue.current.then(async () => {
      if (!currentData.current || !mounted.current) return;
      if (requestPermission) {
        const task = currentData.current.tasks.find((item) => item.id === taskId);
        if (task && !task.completed && reminderDate(task)?.getTime() > Date.now()) {
          try {
            await readReminderPermission({ request: true });
          } catch {
            // Reconciliation will check the current permission and report the outcome.
          }
        }
      }
      if (!mounted.current) return;
      const { tasks } = currentData.current;
      let result;
      try {
        result = await reconcileReminders(tasks);
      } catch {
        result = { statuses: new Map(), allSucceeded: false };
      }
      if (mounted.current && currentData.current.tasks === tasks) {
        setReminderSnapshot({ tasks, statuses: result.statuses });
        if (taskId && !result.allSucceeded && !result.statuses.has(taskId)) {
          Alert.alert('Could not update device reminders', 'Your changes were saved. SnapRemind will try again when you return to the app.');
        }
      }
    });
  }

  function commit(change, reminderUpdate) {
    const pending = writeQueue.current.then(async () => {
      const current = currentData.current;
      try {
        const next = change(current);
        if (next === current) return false;
        await AsyncStorage.setItem(storageKey, JSON.stringify(next));
        currentData.current = next;
        if (mounted.current) setData(next);
        if (next.tasks !== current.tasks) queueReminderSync(reminderUpdate);
        return true;
      } catch {
        Alert.alert('Could not save changes', 'Please try again.');
        return false;
      }
    });
    writeQueue.current = pending;
    return pending;
  }

  function reminderLabel(task) {
    const date = reminderDate(task);
    if (!date || task.completed) return null;
    if (!(date.getTime() > now.getTime())) return 'Reminder time has passed';
    if (reminderSnapshot?.tasks !== data.tasks) return 'Checking reminder…';
    const status = reminderSnapshot.statuses.get(task.id);
    switch (status?.state) {
      case 'scheduled':
        return 'Scheduled for ' + new Date(status.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      case 'unavailable':
        return 'Unavailable. Check device notification settings.';
      case 'expired':
        return 'Reminder time has passed';
      default:
        return 'Could not confirm the reminder on this device';
    }
  }

  const theme = data?.theme ?? (systemTheme === 'dark' ? 'dark' : 'light');
  const c = palettes[theme];
  const today = dateKey(now);

  function button(label, action, { icon, primary, danger, disabled } = {}) {
    const color = primary ? c.onAccent : danger ? c.danger : c.accent;
    return <Pressable accessibilityRole="button" disabled={disabled} onPress={action}
      style={[styles.button, { backgroundColor: primary ? c.accent : c.panel,
        borderColor: primary ? c.accent : c.border, opacity: disabled ? 0.45 : 1 }]}>
      {icon && <Ionicons name={icon} size={19} color={color} />}
      <Text style={{ color, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
    </Pressable>;
  }

  if (!data) return <SafeAreaView style={[styles.center, { backgroundColor: c.bg }]}>
    {loadError ? button('Retry loading tasks', load) : <ActivityIndicator color={c.accent} />}
  </SafeAreaView>;

  const subjectName = (id) => data.subjects.find((subject) => subject.id === id)?.name ?? 'General';
  const active = data.tasks.find((task) => task.id === activeId);
  const sorted = [...data.tasks].sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999') || a.time.localeCompare(b.time));
  const visible = sorted.filter((task) => !filter || task.subject === filter);
  const open = visible.filter((task) => !task.completed);
  const overdue = open.filter((task) => isOverdue(task, now));
  const dueToday = open.filter((task) => task.date === today && !isOverdue(task, now));
  const next = open.filter((task) => task.date > today).slice(0, 3);

  function setTaskCompleted(id, completed) {
    return commit((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id ? { ...task, completed } : task),
    }), { taskId: id });
  }

  function openTask(task) {
    setActiveId(task.id);
    setScreen('details');
  }

  async function chooseImage(camera) {
    if (picking.current || reading.current) return;
    picking.current = true;
    setCaptureError('');
    try {
      if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) {
        setCaptureError('Camera access is off. Import an image or allow camera access in Settings.');
        return;
      }
      const pick = camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync;
      const result = await pick({ mediaTypes: ['images'], quality: 0.85 });
      if (!result.canceled && result.assets[0]) setPhoto(result.assets[0]);
    } catch {
      setCaptureError('Could not open the image. Try another photo or add a task from Today.');
    } finally {
      picking.current = false;
    }
  }

  async function reviewImage(extract) {
    if (!photo || picking.current || reading.current) return;
    reading.current = true;
    setCaptureError('');
    setExtracting(true);
    try {
      const lines = extract ? await extractTextFromImage(photo.uri) : [];
      const nextDraft = draftFromText(lines.flatMap((line) => line.split(/\r?\n/)), data.subjects);
      setDraft(nextDraft);
      setScreen('review');
      if (extract && !nextDraft.notes) Alert.alert('No readable text found', 'Enter the details from the attached image.');
    } catch {
      setCaptureError('Could not read text. Try a clearer image or enter the task details manually.');
    } finally {
      reading.current = false;
      setExtracting(false);
    }
  }

  async function saveTask() {
    if (saving.current) return;
    saving.current = true;
    try {
      await saveDraft();
    } finally {
      saving.current = false;
    }
  }

  async function saveDraft() {
    const error = validateTask(draft);
    if (error) { Alert.alert('Check task details', error); return; }
    const task = { ...draft, title: draft.title.trim(), notes: draft.notes.trim(), id: draft.id ?? makeId() };
    if (!task.date || !task.time) task.reminder = null;
    const requestPermission = !draft.id || task.reminder !== active?.reminder ||
      task.date !== active?.date || task.time !== active?.time;
    let copied;
    const saved = await commit((current) => {
      if (draft.id) {
        if (!current.tasks.some((item) => item.id === task.id)) {
          Alert.alert('Task is no longer available');
          return current;
        }
        const tasks = current.tasks.map((item) => item.id === task.id
          ? { ...item, ...task, completed: item.completed, image: item.image }
          : item);
        return { ...current, tasks };
      }
      if (screen === 'review' && photo) {
        const directory = new Directory(Paths.document, 'announcements');
        directory.create({ idempotent: true, intermediates: true });
        const source = new File(photo.uri);
        const extension = /^\.[a-z0-9]+$/i.test(source.extension) ? source.extension : '.jpg';
        const destination = new File(directory, task.id + extension);
        copied = destination;
        source.copy(destination);
        task.image = destination.uri;
      }
      return { ...current, tasks: [...current.tasks, task] };
    }, { taskId: task.id, requestPermission });
    if (saved) {
      setPhoto(null);
      openTask(task);
    } else if (copied) {
      try { copied.delete(); } catch { /* The task changes were not saved. */ }
    }
  }

  function deleteTask(task) {
    Alert.alert('Delete this task?', task.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (await commit((current) => ({
          ...current,
          tasks: current.tasks.filter((item) => item.id !== task.id),
        }), { taskId: task.id })) {
          if (task.image) {
            try { new File(task.image).delete(); } catch { /* The attachment may already be missing. */ }
          }
          setScreen(null);
        }
      } },
    ]);
  }

  async function saveSubject() {
    const name = subjectForm.trim();
    const subject = { id: makeId(), name };
    if (await commit((current) => {
      if (!name || current.subjects.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
        Alert.alert('Enter a unique subject name');
        return current;
      }
      return { ...current, subjects: [...current.subjects, subject] };
    })) {
      if (screen) setDraft((current) => ({ ...current, subject: subject.id }));
      setSubjectForm(null);
    }
  }

  const panel = { backgroundColor: c.panel, borderColor: c.border };
  const title = (value) => <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>{value}</Text>;
  const muted = (value) => <Text style={{ color: c.muted, lineHeight: 20 }}>{value}</Text>;
  const heading = (value) => <Text accessibilityRole="header" style={[styles.heading, { color: c.text }]}>{value}</Text>;

  function row(task) {
    const late = !task.completed && isOverdue(task, now);
    return <View key={task.id} style={[styles.card, styles.row, panel, late && {
      backgroundColor: c.overdue, borderColor: c.overdue,
    }]}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: task.completed }}
          accessibilityLabel={task.title} style={styles.checkbox} onPress={() => setTaskCompleted(task.id, !task.completed)}>
        <Ionicons size={24} color={task.completed ? c.accent : late ? c.danger : c.muted}
          name={task.completed ? 'checkbox' : 'square-outline'} />
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => openTask(task)} style={styles.taskText}>
        <Text style={{ color: late ? c.danger : c.subject, fontSize: 13 }}>{subjectName(task.subject)}</Text>
        <Text style={[styles.heading, { color: c.text, textDecorationLine: task.completed ? 'line-through' : 'none' }]}>{task.title}</Text>
        {muted(formatDue(task))}
      </Pressable>
    </View>;
  }

  function section(label, tasks, fallback) {
    return <View style={styles.section}>
      <View style={styles.between}>{heading(label)}{muted(tasks.length + (tasks.length === 1 ? ' task' : ' tasks'))}</View>
      {tasks.length ? tasks.map(row) : muted(fallback)}
    </View>;
  }

  function subjectOptions(value, onSelect, all = false) {
    const options = all ? [{ id: null, name: 'All subjects + General' }, ...data.subjects] : data.subjects;
    return <View style={styles.chips}>{options.map((subject) =>
      <Pressable key={subject.id ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: value === subject.id }}
        onPress={() => onSelect(subject.id)} style={[styles.chip, panel, value === subject.id && { backgroundColor: c.selected }]}>
        <Text style={{ color: value === subject.id ? c.accent : c.text }}>{subject.name}</Text>
      </Pressable>)}</View>;
  }

  function filterControl() {
    if (data.subjects.length === 1) return null;
    return <View style={styles.section}>
      {button(filter ? subjectName(filter) : 'All subjects + General', () => setShowFilters(!showFilters),
        { icon: showFilters ? 'chevron-up' : 'filter-outline' })}
      {showFilters && subjectOptions(filter, (value) => { setFilter(value); setShowFilters(false); }, true)}
    </View>;
  }

  function input(label, value, onChangeText, options = {}) {
    return <View style={styles.field}>
      <Text style={{ color: c.muted, fontWeight: '600' }}>{label}</Text>
      <TextInput {...options} accessibilityLabel={label} value={value} onChangeText={onChangeText}
        placeholderTextColor={c.muted} keyboardAppearance={theme}
        style={[styles.input, panel, { color: c.text }, options.multiline && styles.multiline]} />
    </View>;
  }

  function draftInput(label, field, options) {
    return input(label, draft[field], (value) => setDraft((current) => ({ ...current, [field]: value })), options);
  }

  function changeMonth(delta) {
    const target = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(target);
    setSelected(dateKey(target));
  }

  function calendar() {
    const marked = new Set(visible.map((task) => task.date));
    return <View style={[styles.card, panel]}>
      <View style={styles.between}>
        {button('Previous', () => changeMonth(-1), { icon: 'chevron-back' })}
        <Text style={[styles.heading, { color: c.text, textAlign: 'center', flex: 1 }]}>
          {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </Text>
        {button('Next', () => changeMonth(1), { icon: 'chevron-forward' })}
      </View>
      <View style={styles.week}>{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) =>
        <Text key={day} style={[styles.dayLabel, { color: c.muted }]}>{day}</Text>)}</View>
      <View style={styles.grid}>{monthDays(month).map((day, i) => {
        if (!day) return <View key={i} style={styles.day} />;
        const key = dateKey(day);
        return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: selected === key }}
          accessibilityLabel={day.toLocaleDateString(undefined, { dateStyle: 'full' }) + (marked.has(key) ? ', has tasks' : '')}
          onPress={() => setSelected(key)} style={[styles.day, { borderColor: key === today ? c.accent : 'transparent',
            backgroundColor: selected === key ? c.selected : 'transparent' }]}>
          <Text style={{ color: selected === key ? c.accent : c.text }}>{day.getDate()}</Text>
          <View style={[styles.dot, { backgroundColor: marked.has(key) ? c.accent : 'transparent' }]} />
        </Pressable>;
      })}</View>
    </View>;
  }

  function back() {
    if (picking.current || reading.current || saving.current) return;
    if (screen === 'review') setScreen('capture');
    else if (screen === 'edit') setScreen('details');
    else {
      setPhoto(null);
      setCaptureError('');
      setScreen(null);
    }
  }

  function content() {
    if (screen === 'capture') return <>
      {title('Capture task')}
      {muted('Choose a screenshot or take a photo of an announcement.')}
      <View style={styles.actions}>
        <View style={styles.grow}>{button('Import image', () => chooseImage(false), { icon: 'images-outline', disabled: extracting })}</View>
        <View style={styles.grow}>{button('Take photo', () => chooseImage(true), { icon: 'camera-outline', disabled: extracting })}</View>
      </View>
      {!!photo && <Image source={{ uri: photo.uri }} resizeMode="contain" accessibilityLabel="Selected announcement"
        style={[styles.photo, panel]} onError={() => {
          setCaptureError('Could not preview this image. Try choosing it again or pick another image.');
        }} />}
      {!!captureError && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: c.danger }}>
        {captureError}
      </Text>}
      {isSupported && button(extracting ? 'Reading image...' : 'Extract text', () => reviewImage(true),
        { primary: true, disabled: !photo || extracting })}
      {button('Enter details manually', () => reviewImage(false), { primary: !isSupported, disabled: !photo || extracting })}
    </>;

    if (['new', 'review', 'edit'].includes(screen)) return <>
      {title({ new: 'New task', review: 'Review task', edit: 'Edit task' }[screen])}
      {screen === 'review' && <>
        {muted('Check the suggested details against the attached announcement, then fill in anything missing.')}
        <Pressable accessibilityRole="button" accessibilityLabel="View announcement" onPress={() => setViewImage(photo.uri)}>
          <Image source={{ uri: photo.uri }} resizeMode="contain" style={[styles.thumbnail, panel]} />
        </Pressable>
      </>}
      {draftInput('Task title', 'title', { placeholder: 'e.g. Submit UI wireframes', maxLength: 200 })}
      {heading('Subject')}
      {subjectOptions(draft.subject, (subject) => setDraft((current) => ({ ...current, subject })))}
      {button('Add subject', () => setSubjectForm(''), { icon: 'add-outline' })}
      <View style={styles.actions}>
        {draftInput('Due date (optional)', 'date', { placeholder: 'YYYY-MM-DD', maxLength: 10 })}
        {draftInput('Time (optional)', 'time', { placeholder: 'HH:MM', maxLength: 5 })}
      </View>
      {heading('Remind me')}
      <View style={styles.chips}>{reminderOptions.map(([offset, label]) => {
        const checked = (draft.date && draft.time ? draft.reminder ?? null : null) === offset;
        const disabled = offset !== null && (!draft.date || !draft.time);
        return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: checked, disabled }}
          disabled={disabled} onPress={() => setDraft((current) => ({ ...current, reminder: offset }))}
          style={[styles.chip, panel, checked && { backgroundColor: c.selected }, disabled && { opacity: 0.45 }]}>
          <Text style={{ color: checked ? c.accent : c.text }}>{label}</Text>
        </Pressable>;
      })}</View>
      {(!draft.date || !draft.time) && muted('Enter a due date and time to set a reminder.')}
      {draftInput('Notes (optional)', 'notes', { placeholder: 'Add details', multiline: true, maxLength: 4000 })}
      {button('Save task', saveTask, { primary: true })}
    </>;

    if (screen === 'details' && active) {
      const reminder = reminderLabel(active);
      return <>
        {title(active.title)}
        {muted(active.completed ? 'Completed' : isOverdue(active, now) ? 'Overdue' : 'Open')}
        <View style={[styles.card, panel]}>
          {heading('Subject')}{muted(subjectName(active.subject))}
          {heading('Due date')}{muted(formatDue(active))}
          {reminder && <>
            {heading('Reminder')}
            <Text accessibilityLiveRegion="polite" style={{ color: c.muted, lineHeight: 20 }}>{reminder}</Text>
          </>}
          {!!active.notes && <>{heading('Notes')}<Text style={{ color: c.text }}>{active.notes}</Text></>}
        </View>
        {!!active.image && button('Open original announcement', () => setViewImage(active.image), { icon: 'image-outline' })}
        {button(active.completed ? 'Reopen task' : 'Mark completed',
          () => setTaskCompleted(active.id, !active.completed), { primary: true })}
        {button('Edit task', () => { setDraft({ ...active }); setScreen('edit'); })}
        {button('Delete task', () => deleteTask(active), { danger: true })}
      </>;
    }

    if (tab === 'Today') return <>
      {title('Your day, in focus.')}
      {muted(now.toLocaleDateString(undefined, { dateStyle: 'full' }) + ' \u00b7 ' + (overdue.filter((task) => task.date === today).length + dueToday.length) + ' due today')}
      <View style={styles.actions}>
        <View style={styles.grow}>{button('Scan image', () => { setPhoto(null); setScreen('capture'); }, { icon: 'camera-outline', primary: true })}</View>
        <View style={styles.grow}>{button('Add task', () => { setDraft({ ...blankTask }); setScreen('new'); }, { icon: 'add-outline' })}</View>
      </View>
      {filterControl()}
      {section('Needs attention', overdue, 'No overdue tasks.')}
      {section('Today', dueToday, 'Nothing due today.')}
      {section('Next up', next, 'No upcoming deadlines.')}
      {button('View calendar', () => { setTab('Upcoming'); setShowFilters(false); }, { icon: 'calendar-outline' })}
    </>;

    if (tab === 'Upcoming') return <>
      {title('Upcoming')}
      {filterControl()}
      {calendar()}
      {section(parseDate(selected).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
        visible.filter((task) => task.date === selected), 'No tasks on this date.')}
    </>;

    if (tab === 'Tasks') return <>
      {title('All tasks')}
      {muted(sorted.filter((task) => !task.completed).length + ' open')}
      {data.subjects.map((subject) => {
        const tasks = sorted.filter((task) => task.subject === subject.id);
        return tasks.length ? <View key={subject.id}>{section(subject.name, tasks)}</View> : null;
      })}
      {!sorted.length && muted('Add your first task from Today.')}
    </>;

    return <>
      {title('Subjects')}
      {muted('General is available for personal tasks.')}
      {data.subjects.map((subject) => <View key={subject.id} style={[styles.card, panel]}>
        {heading(subject.name)}
        {muted(data.tasks.filter((task) => task.subject === subject.id).length + ' saved')}
      </View>)}
      {button('Add subject', () => setSubjectForm(''), { icon: 'add-outline', primary: true })}
    </>;
  }

  return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
    <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />
    <View style={styles.shell}>
      <View style={[styles.between, styles.header]}>
        {screen ? button('Back', back, { icon: 'chevron-back' }) : <View style={styles.brand}>
          <View style={[styles.logo, { backgroundColor: c.accent }]}><Ionicons name="checkmark" size={20} color={c.onAccent} /></View>
          <Text style={[styles.brandName, { color: c.text }]}>SnapRemind</Text>
        </View>}
        <Pressable accessibilityRole="button" accessibilityLabel={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
            onPress={() => commit((current) => {
              const currentTheme = current.theme ?? systemTheme;
              return { ...current, theme: currentTheme === 'dark' ? 'light' : 'dark' };
            })}
          style={[styles.theme, { backgroundColor: c.panel }]}>
          <Ionicons name={theme === 'dark' ? 'sunny-outline' : 'moon-outline'} size={21} color={c.muted} />
        </Pressable>
      </View>
      <ScrollView key={screen ?? tab} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {content()}
      </ScrollView>
      {!screen && <View style={[styles.nav, panel]}>
        {tabs.map(([name, icon]) => <Pressable key={name} accessibilityRole="tab"
          accessibilityState={{ selected: tab === name }} onPress={() => { setTab(name); setShowFilters(false); }}
          style={[styles.tab, tab === name && { backgroundColor: c.selected }]}>
          <Ionicons name={icon} size={22} color={tab === name ? c.accent : c.muted} />
          <Text style={{ color: tab === name ? c.accent : c.muted, fontSize: 12 }}>{name}</Text>
        </Pressable>)}
      </View>}
    </View>
    <Modal visible={subjectForm !== null} transparent animationType="fade" onRequestClose={() => setSubjectForm(null)}>
      <View style={styles.scrim}><View style={[styles.dialog, panel]}>
        {heading('Add subject')}
        {input('Subject name', subjectForm ?? '', setSubjectForm, { maxLength: 80, autoFocus: true })}
        {button('Save subject', saveSubject, { primary: true })}
        {button('Cancel', () => setSubjectForm(null))}
      </View></View>
    </Modal>
    <Modal visible={!!viewImage} onRequestClose={() => setViewImage(null)}>
      <SafeAreaView style={[styles.imageModal, { backgroundColor: c.bg }]}>
        {button('Close image', () => setViewImage(null), { icon: 'close' })}
        {!!viewImage && <Image accessibilityLabel="Original announcement" source={{ uri: viewImage }}
          resizeMode="contain" style={styles.grow} onError={() => {
            setViewImage(null);
            Alert.alert('Could not open the attachment');
          }} />}
      </SafeAreaView>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shell: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 6 },
  body: { padding: 24, paddingTop: 14, gap: 14 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 32, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontSize: 21, fontWeight: '700' },
  theme: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6 },
  heading: { fontSize: 16, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10 },
  grow: { flex: 1 },
  button: { minHeight: 48, paddingVertical: 10, paddingHorizontal: 10, borderWidth: 1, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  section: { gap: 8 },
  card: { padding: 14, borderWidth: 1, borderRadius: 20, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8 },
  checkbox: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  taskText: { flex: 1, gap: 3, paddingVertical: 3 },
  nav: { flexDirection: 'row', padding: 8, gap: 3, borderTopWidth: 1 },
  tab: { flex: 1, minHeight: 55, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 15 },
  field: { flexGrow: 1, flexBasis: 0, gap: 5 },
  input: { minHeight: 48, padding: 12, borderWidth: 1, borderRadius: 12, fontSize: 16 },
  multiline: { minHeight: 95, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 12, borderWidth: 1, borderRadius: 14 },
  week: { flexDirection: 'row', paddingTop: 8 },
  dayLabel: { width: '14.2857%', textAlign: 'center', fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: '14.2857%', minHeight: 43, borderRadius: 9, borderWidth: 1,
    justifyContent: 'center', alignItems: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  photo: { width: '100%', height: 270, borderRadius: 16 },
  thumbnail: { width: '100%', height: 150, borderRadius: 16 },
  imageModal: { flex: 1, padding: 16 },
  scrim: { flex: 1, backgroundColor: '#0007', justifyContent: 'center', padding: 24 },
  dialog: { padding: 20, borderRadius: 20, borderWidth: 1, gap: 12, width: '100%', maxWidth: 450, alignSelf: 'center' },
});
