import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../services/firebase/config';
import { useAuth } from '../../hooks/useAuth';
import {
  Menu,
  Bell,
  BellRing,
  Sun,
  Moon,
  User,
  UserCheck,
  Calendar,
  Sparkles,
} from 'lucide-react';
import styles from './Header.module.css';

const Header = ({ onMenuClick }) => {
  const navigate = useNavigate();
  const { currentUser } = useAuth() || {};
  const notifRef = useRef(null);

  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Dynamic greeting based on current time
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };

  const userName = currentUser?.displayName || currentUser?.email?.split('@')[0] || 'admin12';
  const todayDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Apply theme
  useEffect(() => {
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  }, [isDark]);

  // Click outside handler for notification dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    if (isDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDropdownOpen]);

  // Real-time listener for new users created during this session
  useEffect(() => {
    const sessionStart = new Date();
    const unsubscribe = onSnapshot(collection(db, 'users'), (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const userData = change.doc.data();

          let createdDate = null;
          if (userData.createdAt?.seconds) {
            createdDate = new Date(userData.createdAt.seconds * 1000);
          } else if (userData.createdAt) {
            createdDate = new Date(userData.createdAt);
          }

          if (createdDate && createdDate.getTime() >= sessionStart.getTime()) {
            const name = userData.fullName || userData.email?.split('@')[0] || 'A New Member';
            const email = userData.email || '';

            const newNotification = {
              id: change.doc.id,
              title: 'New Member Signed Up',
              message: `${name} (${email}) joined FitNova!`,
              time: createdDate,
              read: false,
            };

            setNotifications((prev) => [newNotification, ...prev]);
            setUnreadCount((prev) => prev + 1);

            const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-84.wav');
            audio.volume = 0.45;
            audio.play().catch(() => {});
          }
        }
      });
    });

    return () => unsubscribe();
  }, []);

  const handleNotificationClick = () => {
    setIsDropdownOpen((prev) => !prev);
    if (unreadCount > 0) {
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }
  };

  const clearAllNotifications = () => {
    setNotifications([]);
    setUnreadCount(0);
    setIsDropdownOpen(false);
  };

  const formatRelativeTime = (date) => {
    const diffMs = Date.now() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    return `${diffHr}h ago`;
  };

  return (
    <header className={styles.unifiedHeader}>
      {/* ── Top Navigation & Actions Bar ── */}
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <button className={styles.menuBtn} onClick={onMenuClick} title="Toggle Navigation">
            <Menu size={20} />
          </button>
          <div className={styles.brandBadge}>
            <span className={styles.livePulseDot} />
            <span className={styles.brandTitle}>FitNova Admin Hub</span>
          </div>
        </div>

        <div className={styles.topRight}>
          {/* Live Date Pill */}
          <div className={styles.infoBadge}>
            <Calendar size={15} className={styles.badgeIcon} />
            <span>{todayDate}</span>
          </div>

          {/* Weather Pill */}
          <div className={styles.infoBadge}>
            <Sun size={15} className={styles.badgeIcon} />
            <span>72°F, Sunny</span>
          </div>

          <div className={styles.dividerVertical} />

          {/* Theme Toggle */}
          <button
            className={styles.iconBtn}
            onClick={() => setIsDark(!isDark)}
            title="Toggle Theme"
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {/* Notifications */}
          <div className={styles.notificationWrapper} ref={notifRef}>
            <button
              className={`${styles.iconBtn} ${unreadCount > 0 ? styles.activeBell : ''}`}
              onClick={handleNotificationClick}
              title="Notifications"
            >
              {unreadCount > 0 ? (
                <BellRing size={18} className={styles.wobbleBell} />
              ) : (
                <Bell size={18} />
              )}
              {unreadCount > 0 && <span className={styles.badge}>{unreadCount}</span>}
            </button>

            {/* Notification Dropdown */}
            {isDropdownOpen && (
              <div className={styles.dropdown}>
                <div className={styles.dropdownHeader}>
                  <h4>Activity Monitor</h4>
                  {notifications.length > 0 && (
                    <button className={styles.clearBtn} onClick={clearAllNotifications}>
                      Clear All
                    </button>
                  )}
                </div>
                <div className={styles.dropdownContent}>
                  {notifications.length === 0 ? (
                    <div className={styles.emptyState}>
                      <Bell size={26} className={styles.emptyIcon} />
                      <p>No new member notifications</p>
                      <span className={styles.emptySubtitle}>Live events will appear here in real-time</span>
                    </div>
                  ) : (
                    <ul className={styles.notifList}>
                      {notifications.map((n) => (
                        <li
                          key={n.id}
                          className={styles.notifItem}
                          onClick={() => {
                            setIsDropdownOpen(false);
                            navigate('/notifications');
                          }}
                        >
                          <div className={styles.notifIconCircle}>
                            <UserCheck size={14} color="#10b981" />
                          </div>
                          <div className={styles.notifDetails}>
                            <p className={styles.notifTitle}>{n.title}</p>
                            <p className={styles.notifMessage}>{n.message}</p>
                            <span className={styles.notifTime}>{formatRelativeTime(n.time)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className={styles.dropdownFooter}>
                  <button
                    className={styles.viewAllBtn}
                    onClick={() => {
                      setIsDropdownOpen(false);
                      navigate('/notifications');
                    }}
                  >
                    View All Notifications →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Admin Profile Chip */}
          <button
            className={styles.profileChip}
            onClick={() => {
              setIsDropdownOpen(false);
              navigate('/profile');
            }}
            title="Admin Profile"
          >
            <div className={styles.avatarCircle}>
              <User size={16} />
            </div>
            <span className={styles.profileName}>{userName}</span>
          </button>
        </div>
      </div>

      {/* ── Merged Welcome & Motivation Hero Banner ── */}
      <div className={styles.heroBanner}>
        <div className={styles.heroContentLeft}>
          <h1 className={styles.greetingHeading}>
            {getGreeting()}, <span className={styles.userNameHighlight}>{userName}</span> 👋
          </h1>
          <p className={styles.motivationQuote}>
            "Success usually comes to those who are too busy to be looking for it."
          </p>
        </div>

        <div className={styles.heroContentRight}>
          <div className={styles.systemStatusChip}>
            <Sparkles size={16} className={styles.sparkleIcon} />
            <span>Admin Workspace Operational</span>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
