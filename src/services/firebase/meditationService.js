import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';
import { db, auth } from './config';
import { deleteFromCloudinary } from '../cloudinary/cloudinaryService';

export const CATEGORIES_COLLECTION = 'meditation_categories';
export const SESSIONS_COLLECTION = 'meditation_sessions';
export const MEDITATIONS_COLLECTION = 'meditations';
export const SLEEP_SOUNDS_COLLECTION = 'sleep_sounds';

const LOCAL_STORAGE_KEY = 'fitnova_meditations_local_cache';
const LOCAL_CATEGORIES_KEY = 'fitnova_categories_local_cache';

export const DEFAULT_MEDITATION_CATEGORIES = [
  { id: 'sleep', title: 'Sleep Prep', icon: '🌙', color: '#6366f1', description: 'Bedtime soundscapes & deep rest', displayOrder: 1, isActive: true },
  { id: 'focus', title: 'Focus & Clarity', icon: '🎯', color: '#ef4444', description: 'Binaural beats & white noise for deep work', displayOrder: 2, isActive: true },
  { id: 'calm', title: 'Calm & Relaxation', icon: '🧘‍♂️', color: '#10b981', description: 'Mindfulness & presence exercises', displayOrder: 3, isActive: true },
  { id: 'energy', title: 'Energy Boost', icon: '⚡', color: '#f59e0b', description: 'Pranayama & energizing breathwork', displayOrder: 4, isActive: true },
  { id: 'mindfulness', title: 'Mindfulness', icon: '✨', color: '#8b5cf6', description: 'Daily awareness & mental clarity', displayOrder: 5, isActive: true },
  { id: 'stress_relief', title: 'Stress Relief', icon: '🌊', color: '#06b6d4', description: 'Anxiety reduction & tension release', displayOrder: 6, isActive: true },
  { id: 'breathing', title: 'Deep Breathing', icon: '🌬️', color: '#3b82f6', description: 'Box breathing & 4-7-8 technique', displayOrder: 7, isActive: true },
  { id: 'nature', title: 'Nature & Rain', icon: '🌧️', color: '#22c55e', description: 'Rainforest, thunder & nature sounds', displayOrder: 8, isActive: true },
  { id: 'ocean', title: 'Ocean & Waves', icon: '🌊', color: '#0284c7', description: 'Calming ocean waves & coastal soundscapes', displayOrder: 9, isActive: true },
  { id: 'white_noise', title: 'White Noise', icon: '📻', color: '#64748b', description: 'Pure ambient noise & fan soundscapes', displayOrder: 10, isActive: true },
  { id: 'binaural', title: 'Binaural Beats', icon: '🧠', color: '#a855f7', description: 'Alpha, theta & delta brainwaves', displayOrder: 11, isActive: true },
  { id: 'ambient_music', title: 'Ambient Music', icon: '🎵', color: '#ec4899', description: 'Soft instrumental relaxation tracks', displayOrder: 12, isActive: true },
];

const getLocalCache = (key = LOCAL_STORAGE_KEY) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
};

const saveLocalCache = (items, key = LOCAL_STORAGE_KEY) => {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch (_) { }
};

export const ensureAuth = async () => {
  try {
    if (!auth.currentUser) {
      await signInAnonymously(auth);
    }
  } catch (e) {
    console.warn('Anonymous auth sign-in notice:', e.message);
  }
};

// ── CATEGORY MANAGEMENT ──────────────────────────────────────────────

/**
 * Fetch all categories from Firestore (pre-populating defaults if empty)
 */
export const getCategories = async () => {
  await ensureAuth();
  try {
    const snap = await getDocs(collection(db, CATEGORIES_COLLECTION));
    if (snap.empty) {
      // Seed default categories
      for (const cat of DEFAULT_MEDITATION_CATEGORIES) {
        await setDoc(doc(db, CATEGORIES_COLLECTION, cat.id), {
          ...cat,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
      return DEFAULT_MEDITATION_CATEGORIES;
    }
    const categories = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    categories.sort((a, b) => (a.displayOrder || 99) - (b.displayOrder || 99));
    saveLocalCache(categories, LOCAL_CATEGORIES_KEY);
    return categories;
  } catch (error) {
    console.warn('Error fetching categories from Firestore:', error);
    const cached = getLocalCache(LOCAL_CATEGORIES_KEY);
    return cached.length > 0 ? cached : DEFAULT_MEDITATION_CATEGORIES;
  }
};

/**
 * Real-time subscription to categories
 */
export const subscribeToCategories = (callback) => {
  ensureAuth();
  const q = query(collection(db, CATEGORIES_COLLECTION));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        getCategories().then((cats) => callback(cats));
        return;
      }
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.displayOrder || 99) - (b.displayOrder || 99));
      saveLocalCache(list, LOCAL_CATEGORIES_KEY);
      callback(list);
    },
    (err) => {
      console.warn('Categories subscription error:', err);
      callback(getLocalCache(LOCAL_CATEGORIES_KEY));
    }
  );
};

export const addCategory = async (categoryData) => {
  await ensureAuth();
  const id = categoryData.id || `cat_${Date.now()}`;
  const payload = {
    id,
    title: categoryData.title.trim(),
    icon: categoryData.icon || '🧘‍♂️',
    color: categoryData.color || '#6366f1',
    description: categoryData.description || '',
    displayOrder: Number(categoryData.displayOrder) || 99,
    isActive: categoryData.isActive !== false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(db, CATEGORIES_COLLECTION, id), payload);
  return id;
};

export const updateCategory = async (id, categoryData) => {
  await ensureAuth();
  const payload = {
    ...categoryData,
    updatedAt: new Date().toISOString(),
  };
  await updateDoc(doc(db, CATEGORIES_COLLECTION, id), payload);
};

export const deleteCategory = async (id) => {
  await ensureAuth();
  await deleteDoc(doc(db, CATEGORIES_COLLECTION, id));
};

// ── SESSION MANAGEMENT ────────────────────────────────────────────────

const dedupeSessions = (rawList) => {
  const seenKeys = new Set();
  const result = [];

  for (const s of rawList) {
    if (!s) continue;
    const audioKey = (s.audioUrl || s.url || s.audio || '').trim().toLowerCase();
    const titleKey = (s.title || s.name || '').trim().toLowerCase();
    const uniqueKey = audioKey && audioKey.startsWith('http')
      ? audioKey
      : `${titleKey}_${s.duration || s.durationMinutes || 15}`;

    if (uniqueKey && !seenKeys.has(uniqueKey)) {
      seenKeys.add(uniqueKey);
      result.push(s);
    }
  }
  return result;
};

/**
 * Fetch all meditation & sleep sessions from Firestore
 */
export const getMeditationSessions = async () => {
  try {
    await ensureAuth();
    const mapById = new Map();

    try {
      const snap0 = await getDocs(collection(db, SESSIONS_COLLECTION));
      snap0.docs.forEach((d) => {
        mapById.set(d.id, { id: d.id, collectionName: SESSIONS_COLLECTION, ...d.data() });
      });
    } catch (_) { }

    try {
      const snap1 = await getDocs(collection(db, MEDITATIONS_COLLECTION));
      snap1.docs.forEach((d) => {
        if (!mapById.has(d.id)) {
          mapById.set(d.id, { id: d.id, collectionName: MEDITATIONS_COLLECTION, ...d.data() });
        }
      });
    } catch (_) { }

    try {
      const snap2 = await getDocs(collection(db, SLEEP_SOUNDS_COLLECTION));
      snap2.docs.forEach((d) => {
        if (!mapById.has(d.id)) {
          mapById.set(d.id, { id: d.id, collectionName: SLEEP_SOUNDS_COLLECTION, ...d.data() });
        }
      });
    } catch (_) { }

    const rawSessions = Array.from(mapById.values());
    const sessions = dedupeSessions(rawSessions);
    saveLocalCache(sessions);
    return sessions;
  } catch (error) {
    console.error('Error in getMeditationSessions:', error);
    return getLocalCache();
  }
};

/**
 * Real-time subscription to meditation sessions
 */
export const subscribeToMeditations = (callback) => {
  ensureAuth();
  const q = query(collection(db, SESSIONS_COLLECTION));

  return onSnapshot(
    q,
    async (snap) => {
      const mapById = new Map();
      snap.docs.forEach((d) => {
        mapById.set(d.id, { id: d.id, ...d.data() });
      });

      try {
        const legacySnap = await getDocs(collection(db, MEDITATIONS_COLLECTION));
        legacySnap.docs.forEach((d) => {
          if (!mapById.has(d.id)) {
            mapById.set(d.id, { id: d.id, ...d.data() });
          }
        });
      } catch (_) { }

      const rawList = Array.from(mapById.values());
      const list = dedupeSessions(rawList);
      saveLocalCache(list);
      callback(list);
    },
    (error) => {
      console.warn('Real-time listener notice:', error.message);
      callback(getLocalCache());
    }
  );
};

/**
 * Create or add a new meditation session to Firestore with dual-write compatibility
 */
export const addMeditationSession = async (data) => {
  await ensureAuth();
  const id = data.id || `meditation_${Date.now()}`;
  const cat = data.category || data.focus || data.categoryId || 'mindfulness';
  const titleVal = (data.title || data.name || '').trim();
  const audioVal = (data.audioUrl || data.url || data.audio || '').trim();
  const imageVal =
    (data.coverImage || data.imageUrl || data.image || '').trim() ||
    'https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=300&q=80';
  const guideVal = data.guideName || data.instructor || data.guide || 'FitNova Master';
  const durVal = Number(data.duration || data.durationMinutes) || 15;

  const payload = {
    id,
    docId: id,
    title: titleVal,
    name: titleVal,
    categoryId: cat,
    categoryName: cat,
    category: cat,
    focus: cat,
    guideName: guideVal,
    instructor: guideVal,
    guide: guideVal,
    duration: durVal,
    durationMinutes: durVal,
    audioUrl: audioVal,
    url: audioVal,
    audio: audioVal,
    coverImage: imageVal,
    imageUrl: imageVal,
    image: imageVal,
    description: data.description || '',
    tags: data.tags || '',
    tag: cat,
    featured: Boolean(data.featured || data.isFeatured),
    isFeatured: Boolean(data.featured || data.isFeatured),
    popular: Boolean(data.popular),
    recommended: Boolean(data.recommended),
    newRelease: Boolean(data.newRelease),
    difficulty: data.difficulty || 'Beginner',
    plays: data.plays || 0,
    favorites: data.favorites || 0,
    timeOfDay: data.timeOfDay || 'any',
    status: data.status || 'published',
    displayOrder: Number(data.displayOrder) || 1,
    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const local = getLocalCache().filter((x) => x.id !== id);
  local.unshift(payload);
  saveLocalCache(local);

  try {
    await setDoc(doc(db, SESSIONS_COLLECTION, id), payload);
    await setDoc(doc(db, MEDITATIONS_COLLECTION, id), payload).catch(() => { });
    if (cat === 'sleep' || cat === 'Sleep Prep') {
      await setDoc(doc(db, SLEEP_SOUNDS_COLLECTION, id), payload).catch(() => { });
    }
  } catch (error) {
    console.warn('Firestore setDoc notice (saved in local session):', error.message);
  }

  return id;
};

/**
 * Bulk upload multiple sessions simultaneously
 */
export const batchAddMeditationSessions = async (sessionsArray) => {
  await ensureAuth();
  const batch = writeBatch(db);
  const createdIds = [];

  for (const data of sessionsArray) {
    const id = data.id || `meditation_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const cat = data.category || data.focus || data.categoryId || 'mindfulness';
    const titleVal = (data.title || data.name || '').trim();
    const audioVal = (data.audioUrl || data.url || data.audio || '').trim();
    const imageVal =
      (data.coverImage || data.imageUrl || data.image || '').trim() ||
      'https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=300&q=80';
    const guideVal = data.guideName || data.instructor || data.guide || 'FitNova Master';
    const durVal = Number(data.duration || data.durationMinutes) || 15;

    const payload = {
      id,
      docId: id,
      title: titleVal,
      name: titleVal,
      categoryId: cat,
      categoryName: cat,
      category: cat,
      focus: cat,
      guideName: guideVal,
      instructor: guideVal,
      guide: guideVal,
      duration: durVal,
      durationMinutes: durVal,
      audioUrl: audioVal,
      url: audioVal,
      audio: audioVal,
      coverImage: imageVal,
      imageUrl: imageVal,
      image: imageVal,
      description: data.description || '',
      tags: data.tags || '',
      tag: cat,
      featured: Boolean(data.featured || data.isFeatured),
      isFeatured: Boolean(data.featured || data.isFeatured),
      popular: Boolean(data.popular),
      recommended: Boolean(data.recommended),
      newRelease: Boolean(data.newRelease),
      difficulty: data.difficulty || 'Beginner',
      plays: data.plays || 0,
      favorites: data.favorites || 0,
      timeOfDay: data.timeOfDay || 'any',
      status: data.status || 'published',
      displayOrder: Number(data.displayOrder) || 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    batch.set(doc(db, SESSIONS_COLLECTION, id), payload);
    batch.set(doc(db, MEDITATIONS_COLLECTION, id), payload);
    createdIds.push(id);
  }

  await batch.commit();
  return createdIds;
};

/**
 * Update an existing meditation session in Firestore
 */
export const updateMeditationSession = async (id, data) => {
  await ensureAuth();
  const cat = data.category || data.focus || data.categoryId || 'mindfulness';
  const titleVal = (data.title || data.name || '').trim();
  const audioVal = (data.audioUrl || data.url || data.audio || '').trim();
  const imageVal = (data.coverImage || data.imageUrl || data.image || '').trim();
  const guideVal = data.guideName || data.instructor || data.guide || 'FitNova Master';
  const durVal = Number(data.duration || data.durationMinutes) || 15;

  const payload = {
    title: titleVal,
    name: titleVal,
    categoryId: cat,
    categoryName: cat,
    category: cat,
    focus: cat,
    guideName: guideVal,
    instructor: guideVal,
    guide: guideVal,
    duration: durVal,
    durationMinutes: durVal,
    audioUrl: audioVal,
    url: audioVal,
    audio: audioVal,
    coverImage: imageVal,
    imageUrl: imageVal,
    image: imageVal,
    description: data.description || '',
    tags: data.tags || '',
    tag: cat,
    featured: Boolean(data.featured || data.isFeatured),
    isFeatured: Boolean(data.featured || data.isFeatured),
    popular: Boolean(data.popular),
    recommended: Boolean(data.recommended),
    newRelease: Boolean(data.newRelease),
    difficulty: data.difficulty || 'Beginner',
    timeOfDay: data.timeOfDay || 'any',
    status: data.status || 'published',
    updatedAt: new Date().toISOString(),
  };

  const local = getLocalCache().map((x) => (x.id === id ? { ...x, ...payload } : x));
  saveLocalCache(local);

  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, id), payload).catch(() => { });
    await updateDoc(doc(db, MEDITATIONS_COLLECTION, id), payload).catch(() => { });
    await updateDoc(doc(db, SLEEP_SOUNDS_COLLECTION, id), payload).catch(() => { });
  } catch (error) {
    console.warn('Firestore update notice:', error.message);
  }
};

/**
 * Patch specific fields on a session
 */
export const patchMeditationSession = async (id, patch) => {
  await ensureAuth();
  const patchWithTimestamp = { ...patch, updatedAt: new Date().toISOString() };

  const local = getLocalCache().map((x) => (x.id === id ? { ...x, ...patchWithTimestamp } : x));
  saveLocalCache(local);

  try {
    await updateDoc(doc(db, SESSIONS_COLLECTION, id), patchWithTimestamp).catch(() => { });
    await updateDoc(doc(db, MEDITATIONS_COLLECTION, id), patchWithTimestamp).catch(() => { });
    await updateDoc(doc(db, SLEEP_SOUNDS_COLLECTION, id), patchWithTimestamp).catch(() => { });
  } catch (error) {
    console.warn('Firestore patch notice:', error.message);
  }
};

/**
 * Delete a meditation session from Firestore AND Cloudinary
 */
export const deleteMeditationSession = async (id, session = {}) => {
  try {
    if (!id) return;
    const targetId = String(id).trim();

    const audioUrl = session.audioUrl || session.url || session.audio || '';
    if (audioUrl && audioUrl.includes('res.cloudinary.com')) {
      try {
        await deleteFromCloudinary(audioUrl, 'video');
      } catch (e) {
        console.warn('Cloudinary audio delete notice:', e.message);
      }
    }

    const imageUrl = session.coverImage || session.imageUrl || session.image || '';
    if (imageUrl && imageUrl.includes('res.cloudinary.com')) {
      try {
        await deleteFromCloudinary(imageUrl, 'image');
      } catch (e) {
        console.warn('Cloudinary image delete notice:', e.message);
      }
    }

    await Promise.all([
      deleteDoc(doc(db, SESSIONS_COLLECTION, targetId)).catch(() => { }),
      deleteDoc(doc(db, MEDITATIONS_COLLECTION, targetId)).catch(() => { }),
      deleteDoc(doc(db, SLEEP_SOUNDS_COLLECTION, targetId)).catch(() => { }),
    ]);

    const updatedCache = getLocalCache().filter((x) => x.id !== targetId);
    saveLocalCache(updatedCache);
  } catch (error) {
    console.error('Error deleting session:', error);
    throw error;
  }
};

export const MEDITATION_FOCUS_AREAS = DEFAULT_MEDITATION_CATEGORIES.map((c) => ({
  value: c.id,
  label: `${c.icon} ${c.title}`,
}));

export const FOCUS_AREA_IMAGES = {
  mindfulness: 'https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=300&q=80',
  focus: 'https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=300&q=80',
  stress_relief: 'https://images.unsplash.com/photo-1518241353330-0f7941c2d9b5?auto=format&fit=crop&w=300&q=80',
  sleep: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=300&q=80',
  nature: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=300&q=80',
  ocean: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=300&q=80',
  white_noise: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=300&q=80',
  binaural: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=300&q=80',
  ambient_music: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=300&q=80',
  breathing: 'https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=300&q=80',
  energy: 'https://images.unsplash.com/photo-1470240731273-7821a6eeb6bd?auto=format&fit=crop&w=300&q=80',
};

export const getAvailableCloudinaryAudios = async () => {
  try {
    const sessions = await getMeditationSessions();
    return sessions.filter((s) => Boolean(s.audioUrl || s.url || s.audio));
  } catch (e) {
    return [];
  }
};

export const getMeditations = getMeditationSessions;
export const createMeditation = addMeditationSession;
export const updateMeditation = async (id, data) => updateMeditationSession(id, data);
export const patchMeditation = async (id, patch) => patchMeditationSession(id, patch);
export const deleteMeditation = async (id, session) => deleteMeditationSession(id, session);
