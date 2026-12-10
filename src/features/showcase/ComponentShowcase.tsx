import { useState } from "react";
import {
  Badge,
  Button,
  Checkbox,
  ColorPicker,
  ContextMenu,
  Dialog,
  Divider,
  Icon,
  IconButton,
  ListItem,
  Menu,
  NumberField,
  Popover,
  ProgressBar,
  RadioGroup,
  RangeSlider,
  ScrollArea,
  SegmentedControl,
  Select,
  Skeleton,
  Slider,
  Spinner,
  Splitter,
  Switch,
  Tabs,
  TextField,
  ToggleButton,
  Tooltip,
  TreeItem,
  type CheckedState,
  type IconName,
} from "../../components/ui";
import { useToastStore } from "../../stores/toastStore";
import styles from "./ComponentShowcase.module.css";

const SHOWCASE_ICONS: readonly IconName[] = [
  "grid",
  "folder",
  "album",
  "heart",
  "search",
  "sliders",
  "crop",
  "filter",
  "pen",
  "wand",
  "resize",
  "compare",
  "rotate-cw",
  "fullscreen",
  "info",
  "trash",
  "undo",
  "redo",
  "star",
  "sparkles",
];

export function ComponentShowcase() {
  const pushToast = useToastStore((s) => s.push);

  const [favPressed, setFavPressed] = useState(false);
  const [swChecked, setSwChecked] = useState(false);
  const [cbChecked, setCbChecked] = useState<CheckedState>("indeterminate");
  const [radioVal, setRadioVal] = useState<"a" | "b" | "c">("a");

  const [exposure, setExposure] = useState(0.3);
  const [zoomRange, setZoomRange] = useState<readonly [number, number]>([25, 75]);
  const [numVal, setNumVal] = useState(100);
  const [searchText, setSearchText] = useState("");
  const [sortBy, setSortBy] = useState("date");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<"light" | "color" | "detail">("light");
  const [viewMode, setViewMode] = useState<"fit" | "grid">("fit");
  const [pickedColor, setPickedColor] = useState("#4C8DFF");

  return (
    <div className={styles.root} data-testid="showcase-page">
      <div className={styles.header}>
        <div>
          <div className={styles.title}>Pustaka Komponen UI</div>
          <div className={styles.subtitle}>
            Seluruh komponen dibangun khusus di atas div/span/svg/canvas dengan ARIA & transisi
            halus.
          </div>
        </div>
        <div className={styles.row}>
          <Badge variant="accent" testId="sc-badge">
            27 Komponen
          </Badge>
          <Button
            variant="primary"
            icon="sparkles"
            testId="sc-trigger-toast"
            onClick={() =>
              pushToast({
                title: "Perubahan disimpan",
                message: "Preset warna dan pencahayaan diperbarui.",
                tone: "success",
              })
            }
          >
            Tampilkan Toast
          </Button>
        </div>
      </div>

      <div className={styles.grid}>
        <div className={styles.card}>
          <div className={styles.cardTitle}>Button, IconButton & Toggle</div>
          <div className={styles.row}>
            <Button variant="primary" icon="plus">
              Tambah folder
            </Button>
            <Button variant="secondary" icon="compare">
              Bandingkan
            </Button>
            <Button variant="ghost">Batal</Button>
            <Button variant="danger" icon="trash" size="sm">
              Hapus
            </Button>
          </div>
          <div className={styles.row}>
            <IconButton icon="rotate-cw" ariaLabel="Putar kanan" />
            <IconButton icon="info" ariaLabel="Info foto" active />
            <IconButton icon="fullscreen" ariaLabel="Layar penuh" />
            <ToggleButton
              icon="heart"
              pressed={favPressed}
              onPressedChange={setFavPressed}
              ariaLabel="Favoritkan"
              testId="sc-toggle-btn"
            >
              {favPressed ? "Difavoritkan" : "Favorit"}
            </ToggleButton>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>Switch, Checkbox & RadioGroup</div>
          <div className={styles.col}>
            <Switch
              checked={swChecked}
              onCheckedChange={setSwChecked}
              label="Mode hemat animasi"
              testId="sc-switch"
            />
            <Checkbox
              checked={cbChecked}
              onCheckedChange={(next) => setCbChecked(next)}
              label="Pilih semua foto di tanggal ini"
              testId="sc-checkbox-indeterminate"
            />
            <RadioGroup
              value={radioVal}
              onValueChange={setRadioVal}
              ariaLabel="Rasio grid"
              options={[
                { value: "a", label: "Asli (4:3)", testId: "sc-radio-a" },
                { value: "b", label: "Persegi (1:1)", testId: "sc-radio-b" },
                { value: "c", label: "Rapat", testId: "sc-radio-c" },
              ]}
            />
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>Slider, RangeSlider & NumberField</div>
          <div className={styles.col}>
            <Slider
              label="Eksposur"
              value={exposure}
              defaultValue={0}
              min={-2}
              max={2}
              step={0.1}
              origin="center"
              snapPoints={[0]}
              formatValue={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`}
              onValueChange={setExposure}
              testId="sc-slider-exposure"
            />
            <RangeSlider
              label="Rentang tonal"
              value={zoomRange}
              defaultValue={[25, 75]}
              min={0}
              max={100}
              onValueChange={setZoomRange}
              minTestId="sc-range-slider-min"
              maxTestId="sc-range-slider-max"
            />
            <div className={styles.row}>
              <NumberField
                value={numVal}
                onValueChange={setNumVal}
                min={10}
                max={400}
                step={10}
                suffix="%"
                ariaLabel="Persentase zoom"
                decTestId="sc-number-dec"
                incTestId="sc-number-inc"
                valueTestId="sc-number-value"
              />
            </div>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>TextField & Select / Dropdown</div>
          <div className={styles.col}>
            <TextField
              value={searchText}
              onValueChange={setSearchText}
              leadingIcon="search"
              placeholder="Cari foto, tanggal, kamera"
              ariaLabel="Cari foto"
              inputTestId="sc-textfield-input"
              clearTestId="sc-textfield-clear"
            />
            <Select
              value={sortBy}
              onValueChange={setSortBy}
              ariaLabel="Urutkan foto"
              triggerTestId="sc-select-trigger"
              options={[
                { value: "date", label: "Tanggal diambil", testId: "sc-select-option-date" },
                { value: "name", label: "Nama file", testId: "sc-select-option-name" },
                { value: "size", label: "Ukuran file", testId: "sc-select-option-size" },
              ]}
            />
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>Menu, ContextMenu, Tooltip, Popover & Dialog</div>
          <div className={styles.row}>
            <Menu
              triggerTestId="sc-menu-trigger"
              trigger={
                <Button variant="secondary" icon="more-horizontal">
                  Menu aksi
                </Button>
              }
              items={[
                {
                  id: "copy",
                  label: "Salin gambar",
                  icon: "copy",
                  shortcut: "Ctrl+C",
                  testId: "sc-menu-item-copy",
                  onSelect: () => pushToast({ title: "Disalin ke clipboard", tone: "info" }),
                },
                { id: "sep", separator: true },
                {
                  id: "del",
                  label: "Hapus ke Recycle Bin",
                  icon: "trash",
                  shortcut: "Del",
                  danger: true,
                },
              ]}
            />

            <Tooltip content="Tekan E untuk masuk mode Editor">
              <div data-testid="sc-tooltip-target">
                <Button variant="ghost" icon="sliders">
                  Hover tooltip
                </Button>
              </div>
            </Tooltip>

            <Popover
              triggerTestId="sc-popover-trigger"
              contentTestId="sc-popover-content"
              trigger={
                <Button variant="secondary" icon="info">
                  Popover
                </Button>
              }
              content={
                <div className={styles.col}>
                  <div className={styles.cardTitle}>Ringkasan EXIF</div>
                  <div className={styles.subtitle}>Sony A7 IV · 35 mm f/1.8 · ISO 100</div>
                </div>
              }
            />

            <Button variant="secondary" testId="sc-open-dialog" onClick={() => setDialogOpen(true)}>
              Buka Dialog
            </Button>
          </div>

          <ContextMenu
            areaTestId="sc-context-area"
            menuTestId="sc-context-menu"
            items={[
              { id: "open", label: "Buka di Viewer", icon: "eye" },
              { id: "edit", label: "Edit foto", icon: "sliders" },
              { id: "fav", label: "Tambahkan ke Favorit", icon: "heart" },
            ]}
          >
            <div className={styles.ctxBox}>Klik kanan di area ini untuk ContextMenu</div>
          </ContextMenu>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>Tabs, SegmentedControl & Status</div>
          <SegmentedControl
            value={viewMode}
            onValueChange={setViewMode}
            ariaLabel="Mode tampilan"
            options={[
              { value: "fit", label: "Fit Layar", testId: "sc-seg-fit" },
              { value: "grid", label: "Grid Rapat", testId: "sc-seg-grid" },
            ]}
          />
          <Tabs
            value={editorTab}
            onValueChange={setEditorTab}
            items={[
              {
                id: "light",
                label: "Cahaya",
                testId: "sc-tab-light",
                panelTestId: "sc-tabpanel-light",
                content: <div className={styles.subtitle}>Kontrol Eksposur, Kontras, Sorotan.</div>,
              },
              {
                id: "color",
                label: "Warna",
                testId: "sc-tab-color",
                panelTestId: "sc-tabpanel-color",
                content: (
                  <div className={styles.subtitle}>Kontrol Saturasi, Kehangatan, Kurva.</div>
                ),
              },
              {
                id: "detail",
                label: "Detail",
                testId: "sc-tab-detail",
                panelTestId: "sc-tabpanel-detail",
                content: <div className={styles.subtitle}>Kontrol Ketajaman, Vignette, Grain.</div>,
              },
            ]}
          />
          <Divider testId="sc-divider" />
          <div className={styles.row}>
            <Spinner testId="sc-spinner" />
            <div style={{ flex: 1 }}>
              <ProgressBar value={68} ariaLabel="Progres pengindeksan" />
            </div>
            <Badge variant="success">68%</Badge>
          </div>
          <div className={styles.row}>
            <Skeleton width={88} height={56} testId="sc-skeleton" />
            <div className={styles.col} style={{ flex: 1 }}>
              <Skeleton width="70%" height={14} />
              <Skeleton width="45%" height={12} />
            </div>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>Splitter, Tree & ScrollArea</div>
          <div className={styles.splitWrap}>
            <Splitter
              defaultSize={42}
              handleTestId="sc-splitter-handle"
              first={
                <ScrollArea maxHeight={130} className={styles.scrollBox}>
                  <div role="tree" aria-label="Folder foto">
                    <TreeItem label="Pictures" meta="142" testId="sc-tree-pictures">
                      <TreeItem label="Liburan 2026" depth={1} selected meta="48" />
                      <TreeItem label="Bromo" depth={1} meta="94" />
                    </TreeItem>
                    <ListItem label="Screenshots" icon="grid" meta="18" />
                    <ListItem label="Wallpaper" icon="star" meta="12" />
                    <ListItem label="Ekspor" icon="download" meta="9" />
                  </div>
                </ScrollArea>
              }
              second={
                <div className={styles.splitPane}>
                  Panel kanan dapat digeser via drag atau panah keyboard pada pembatas.
                </div>
              }
            />
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>ColorPicker & Sistem Ikon (1.5px stroke)</div>
          <div className={styles.row} style={{ alignItems: "flex-start" }}>
            <ColorPicker
              value={pickedColor}
              onValueChange={setPickedColor}
              testId="sc-colorpicker"
              hexTestId="sc-colorpicker-hex"
            />
            <div style={{ flex: 1 }} className={styles.iconGrid}>
              {SHOWCASE_ICONS.map((iconName) => (
                <div key={iconName} className={styles.iconCell} title={iconName}>
                  <Icon name={iconName} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="Simpan perubahan foto?"
        testId="sc-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setDialogOpen(false);
                pushToast({ title: "Foto berhasil disimpan", tone: "success" });
              }}
            >
              Simpan salinan
            </Button>
          </>
        }
      >
        Perubahan non-destruktif akan disimpan ke sidecar Vistra dan salinan resolusi penuh akan
        dibuat.
      </Dialog>
    </div>
  );
}
