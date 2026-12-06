import { useCallback, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../ui";
import { useTranslation } from "../../i18n/useTranslation";
import { useLibraryStore } from "../../stores/libraryStore";
import { useThemeStore, type NavSection } from "../../stores/themeStore";
import styles from "./Sidebar.module.css";

interface NavItemDef {
  readonly id: NavSection;
  readonly icon: ReactNode;
}

const PRIMARY_NAV: readonly NavItemDef[] = [
  {
    id: "collection",
    icon: <Icon name="grid" />,
  },
  {
    id: "folders",
    icon: <Icon name="folder" />,
  },
  {
    id: "albums",
    icon: <Icon name="album" />,
  },
  {
    id: "favorites",
    icon: <Icon name="heart" />,
  },
];

const SETTINGS_NAV: NavItemDef = {
  id: "settings",
  icon: <Icon name="settings" />,
};

const ALL_NAV_IDS: readonly NavSection[] = [...PRIMARY_NAV.map((n) => n.id), SETTINGS_NAV.id];

export function Sidebar() {
  const { t } = useTranslation();
  const activeNav = useThemeStore((s) => s.activeNav);
  const setActiveNav = useThemeStore((s) => s.setActiveNav);
  const syncNavContext = useLibraryStore((s) => s.syncNavContext);

  const selectNav = useCallback(
    (id: NavSection) => {
      if (id === "collection" || id === "favorites") {
        syncNavContext(id === "favorites");
      }
      setActiveNav(id);
    },
    [setActiveNav, syncNavContext],
  );

  const labelFor: Record<NavSection, string> = {
    collection: t.nav.collection,
    folders: t.nav.folders,
    albums: t.nav.albums,
    favorites: t.nav.favorites,
    showcase: t.nav.showcase,
    settings: t.nav.settings,
  };

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>, id: NavSection) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectNav(id);
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = ALL_NAV_IDS.indexOf(id);
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const nextId = ALL_NAV_IDS[(idx + delta + ALL_NAV_IDS.length) % ALL_NAV_IDS.length];
        if (nextId) {
          selectNav(nextId);
          const nextEl = document.querySelector<HTMLDivElement>(
            `[data-testid="nav-item-${nextId}"]`,
          );
          nextEl?.focus();
        }
      }
    },
    [selectNav],
  );

  const renderItem = (item: NavItemDef, extraClass?: string) => {
    const isActive = activeNav === item.id;
    const label = labelFor[item.id];
    return (
      <div
        key={item.id}
        role="tab"
        tabIndex={0}
        aria-selected={isActive}
        aria-label={label}
        data-testid={`nav-item-${item.id}`}
        className={`${styles.navItem} ${isActive ? styles.navItemActive : ""} ${extraClass ?? ""}`}
        onClick={() => selectNav(item.id)}
        onKeyDown={(e) => handleKeyDown(e, item.id)}
      >
        {item.icon}
        <span className={styles.navLabel}>{label}</span>
      </div>
    );
  };

  return (
    <div
      className={styles.sidebar}
      role="tablist"
      aria-orientation="vertical"
      aria-label="Navigasi utama"
      data-testid="sidebar"
    >
      {PRIMARY_NAV.map((item) => renderItem(item))}
      <div className={styles.spacer} />
      {renderItem(SETTINGS_NAV, styles.settingsNavItem)}
    </div>
  );
}
