import React from "react";
import {
  Activity, AlertTriangle, ArchiveRestore, ArrowLeft, ArrowRight, ArrowUp,
  ArrowUpRight, BadgeCheck, BadgeX, Book, BookCheck, BookMarked, BookOpen,
  BookOpenText, Bug, CalendarDays, Check, CheckCircle2, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleHelp,
  CircleX, ClipboardCheck, Clock3, Construction, Copy, Database,
  DatabaseBackup, Download, ExternalLink, File, FileArchive, FileBarChart,
  FileCheck2, FileInput, FilePlus2, FileSearch2, FileText, FileType2, Files,
  FolderInput, FolderKanban, FolderPlus, Globe2, GraduationCap, GripVertical,
  Highlighter, History, Home, Inbox, Info, KeyRound, LayoutGrid, LayoutList,
  Library, LibraryBig, Lightbulb, Link, Link2, Link2Off, ListChecks, ListTree,
  LoaderCircle, LocateFixed, LockKeyhole, Maximize2, Minus, Moon,
  MoreHorizontal, MousePointerClick, Newspaper, NotebookPen, PanelRight,
  PanelTop, PanelTopOpen, Paperclip, Pause, PenLine, Pencil, Play, Plus,
  Puzzle, Quote, Radio, RefreshCw, Replace, ReplaceAll, RotateCcw, Rows3,
  Save, ScanSearch, ScanText, ScrollText, Search, SearchCheck, SearchX,
  Settings, Settings2, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles,
  Star, StickyNote, Sun, Table2, Tag, Tags, Target, Trash, Trash2,
  TriangleAlert, Type, Upload, UploadCloud, UserPlus, Verified, Volume, X,
  XCircle,
} from "lucide-react";

const icons = {
  Activity, AlertTriangle, ArchiveRestore, ArrowLeft, ArrowRight, ArrowUp,
  ArrowUpRight, BadgeCheck, BadgeX, Book, BookCheck, BookMarked, BookOpen,
  BookOpenText, Bug, CalendarDays, Check, CheckCircle2, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleHelp,
  CircleX, ClipboardCheck, Clock3, Construction, Copy, Database,
  DatabaseBackup, Download, ExternalLink, File, FileArchive, FileBarChart,
  FileCheck2, FileInput, FilePlus2, FileSearch2, FileText, FileType2, Files,
  FolderInput, FolderKanban, FolderPlus, Globe2, GraduationCap, GripVertical,
  Highlighter, History, Home, Inbox, Info, KeyRound, LayoutGrid, LayoutList,
  Library, LibraryBig, Lightbulb, Link, Link2, Link2Off, ListChecks, ListTree,
  LoaderCircle, LocateFixed, LockKeyhole, Maximize2, Minus, Moon,
  MoreHorizontal, MousePointerClick, Newspaper, NotebookPen, PanelRight,
  PanelTop, PanelTopOpen, Paperclip, Pause, PenLine, Pencil, Play, Plus,
  Puzzle, Quote, Radio, RefreshCw, Replace, ReplaceAll, RotateCcw, Rows3,
  Save, ScanSearch, ScanText, ScrollText, Search, SearchCheck, SearchX,
  Settings, Settings2, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles,
  Star, StickyNote, Sun, Table2, Tag, Tags, Target, Trash, Trash2,
  TriangleAlert, Type, Upload, UploadCloud, UserPlus, Verified, Volume, X,
  XCircle,
};

export default function Icon({ name, size = 17, ...props }) {
  const Component = icons[name] || Circle;
  return <Component size={size} {...props} />;
}
