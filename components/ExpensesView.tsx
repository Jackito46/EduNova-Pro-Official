import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Calendar,
  CalendarClock,
  FileText,
  Wallet,
  TrendingDown,
  Loader2,
  RefreshCw,
  Tag,
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Save,
  Building2,
  X,
  Eye,
  Printer,
  RotateCcw,
  Layers
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, isValidUuid } from '../supabase';
import Modal from './Modal';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { AcademicSessionPill } from './AcademicSessionPill';
import { DatePickerPill } from './DatePickerPill';
import { SelectPill, SelectOption } from './SelectPill';
import { AuditLogger } from '../utils/auditLogger';
import { UserProfile } from '../types';
import { isCashDateLocked } from '../services/cashClosureService';
import { getLocalTodayString } from '../utils/dateUtils';
import { useSchool } from '../contexts/SchoolContext';
import {
  getAcademicYearScope,
  sortAcademicYearsChronologically,
  emitFinanceDataUpdated
} from '../utils/academicYearScope';
import {
  canAccessAllCampuses,
  resolveEffectiveCampusId,
  shouldIncludeUntaggedCampusRows
} from '../utils/campusScope';

const fmtNum = (val: number, decimals = 0): string => {
  const n = Number(val) || 0;
  if (decimals > 0) {
    return n.toLocaleString('fr-FR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }
  return Math.round(n).toLocaleString('fr-FR');
};

const toLocalDayStart = (val: any): Date | null => {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
};

const toDateKey = (val: any): string => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA');
};

const formatShortDateFR = (val: any): string => {
  const d = toLocalDayStart(val);
  return d ? d.toLocaleDateString('fr-FR') : '—';
};

const isExpenseExcludedStatus = (exp: any): boolean => {
  const st = String(exp?.status || '').toUpperCase().trim();
  return st === 'ANNULE' || st === 'ANNULÉ' || st === 'REJETE' || st === 'REJETÉ' || st === 'CANCELLED' || st === 'REJECTED';
};

const getSessionDateAuditBadge = (
  rawDate: any,
  yearObj: any
): { code: 'BEFORE_CREATION' | 'PRE_SESSION' | 'POST_SESSION' | 'IN_SESSION' | 'NO_SESSION'; label: string; badgeClass: string; tooltip: string } => {
  if (!yearObj) return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  const pDay = toLocalDayStart(rawDate);
  if (!pDay) return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  const createdDay = toLocalDayStart(yearObj.created_at);
  const startDay = toLocalDayStart(yearObj.start_date);
  const endDay = toLocalDayStart(yearObj.end_date);

  if (createdDay && pDay.getTime() < createdDay.getTime()) {
    return {
      code: 'BEFORE_CREATION',
      label: 'Antérieur création',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: `Antérieur à la création de la session ${yearObj.label || ''} (${formatShortDateFR(yearObj.created_at)})`
    };
  }
  if (startDay && pDay.getTime() < startDay.getTime()) {
    return {
      code: 'PRE_SESSION',
      label: 'Pré-rentrée',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      tooltip: `Dépense enregistrée avant le début de la session (${formatShortDateFR(yearObj.start_date)})`
    };
  }
  if (endDay && pDay.getTime() > endDay.getTime()) {
    return {
      code: 'POST_SESSION',
      label: 'Après clôture',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      tooltip: `Postérieur à la fin officielle de la session (${formatShortDateFR(yearObj.end_date)})`
    };
  }
  return { code: 'IN_SESSION', label: '', badgeClass: '', tooltip: '' };
};

const ExpensesView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const {
    school,
    terminology,
    currentCampusId,
    campuses,
    activeAcademicYear,
    selectedAcademicYear,
    selectedAcademicYearId
  } = useSchool();
  const navigate = useNavigate();

  const hasMultipleCampuses = Array.isArray(campuses) && campuses.length > 1;
  const userCanAccessAllCampuses = useMemo(
    () => canAccessAllCampuses(user, campuses),
    [user, campuses]
  );

  const [selectedCampusFilterId, setSelectedCampusFilterId] = useState<string>(() => {
    if (!userCanAccessAllCampuses && user.campus_id) return user.campus_id;
    return currentCampusId && isValidUuid(currentCampusId) ? currentCampusId : 'all';
  });

  // Synchroniser le filtre campus quand le contexte global change (pour les utilisateurs multi-campus)
  useEffect(() => {
    if (!userCanAccessAllCampuses && user.campus_id) {
      setSelectedCampusFilterId(user.campus_id);
      return;
    }
    if (currentCampusId && isValidUuid(currentCampusId)) {
      setSelectedCampusFilterId(currentCampusId);
    } else if (!currentCampusId || currentCampusId === 'all' || currentCampusId === 'GLOBAL') {
      setSelectedCampusFilterId('all');
    }
  }, [currentCampusId, userCanAccessAllCampuses, user.campus_id]);

  const effectiveCampusId = useMemo(
    () => (hasMultipleCampuses ? resolveEffectiveCampusId(user, selectedCampusFilterId, campuses) : null),
    [hasMultipleCampuses, user, selectedCampusFilterId, campuses]
  );
  const includeUntaggedCampus = useMemo(
    () => shouldIncludeUntaggedCampusRows(effectiveCampusId, campuses),
    [effectiveCampusId, campuses]
  );

  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [exchangeRate, setExchangeRate] = useState<number>(132.5);
  const [activeTab, setActiveTab] = useState<'list' | 'categories'>('list');

  // Filtres
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYearId, setSelectedYearId] = useState<string>('all');
  const hasInitializedYearRef = useRef(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [activeQuickPeriod, setActiveQuickPeriod] = useState<string>('');

  // Pagination & Modals
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);
  const [selectedExpenseForNote, setSelectedExpenseForNote] = useState<any | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);

  // Suppression dépense
  const [deleteCandidate, setDeleteCandidate] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Gestion des catégories
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<any | null>(null);
  const [categoryForm, setCategoryForm] = useState({ label: '', icon: 'Tag' });
  const [isSavingCategory, setIsSavingCategory] = useState(false);
  const [deleteCategoryCandidate, setDeleteCategoryCandidate] = useState<any | null>(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);

  const fetchSeqRef = useRef(0);

  const academicYearLabel = terminology?.academicYear || 'Session scolaire';

  const getCampusName = useCallback(
    (campusId?: string | null) => {
      if (!campusId) return 'Siège / Principal';
      const found = campuses?.find((c) => c.id === campusId);
      return found ? found.name : 'Annexe';
    },
    [campuses]
  );

  const activeCampusLabel = useMemo(() => {
    if (!hasMultipleCampuses) return campuses?.[0]?.name || school?.name || 'Établissement';
    if (effectiveCampusId) return getCampusName(effectiveCampusId);
    return 'Tous les Campus';
  }, [hasMultipleCampuses, campuses, school?.name, effectiveCampusId, getCampusName]);

  const yearsMap = useMemo(() => {
    const map = new Map<string, any>();
    academicYears.forEach((y) => map.set(y.id, y));
    return map;
  }, [academicYears]);

  const selectedYearObj = useMemo(
    () => (selectedYearId !== 'all' ? yearsMap.get(selectedYearId) || null : null),
    [selectedYearId, yearsMap]
  );

  const yearScope = useMemo(
    () => getAcademicYearScope(academicYears, selectedYearObj),
    [academicYears, selectedYearObj]
  );

  const categoryOptions: SelectOption[] = useMemo(() => {
    return [
      { value: 'all', label: 'Toutes les catégories', icon: Tag },
      { value: 'uncategorized', label: 'Non catégorisée', icon: AlertCircle },
      ...categories.map((c) => ({
        value: c.id,
        label: c.label,
        icon: Tag
      }))
    ];
  }, [categories]);

  const campusOptions: SelectOption[] = useMemo(() => {
    if (!campuses) return [];
    return [
      { value: 'all', label: 'Tous les Campus', icon: Building2 },
      ...campuses.map((c) => ({ value: c.id, label: c.name, icon: Building2 }))
    ];
  }, [campuses]);

  const fetchData = useCallback(async () => {
    if (!user?.school_id) {
      setLoading(false);
      return;
    }
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setDbError(null);
    try {
      let expensesQuery = supabase
        .from('expenses')
        .select('*, category_ref:expense_categories(id, label, icon)')
        .eq('school_id', user.school_id);

      if (effectiveCampusId && isValidUuid(effectiveCampusId)) {
        expensesQuery = includeUntaggedCampus
          ? expensesQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`)
          : expensesQuery.eq('campus_id', effectiveCampusId);
      }

      const [yearsRes, catRes, rateRes, expensesRes] = await Promise.all([
        supabase
          .from('academic_years')
          .select('*')
          .eq('school_id', user.school_id),
        supabase
          .from('expense_categories')
          .select('*')
          .eq('school_id', user.school_id)
          .order('label'),
        supabase
          .from('exchange_rates')
          .select('*')
          .eq('school_id', user.school_id)
          .order('effective_date', { ascending: false })
          .limit(1),
        expensesQuery
      ]);

      if (seq !== fetchSeqRef.current) return;

      if (yearsRes.error) {
        console.error('Erreur chargement années académiques:', yearsRes.error);
      }

      const sortedYears = sortAcademicYearsChronologically(yearsRes.data || []);
      setAcademicYears(sortedYears);

      if (!hasInitializedYearRef.current) {
        hasInitializedYearRef.current = true;
        const contextYearId = selectedAcademicYearId || selectedAcademicYear?.id || activeAcademicYear?.id;
        const foundContext = contextYearId ? sortedYears.find((y: any) => y.id === contextYearId) : null;
        const fallbackActive = sortedYears.find((y: any) => y.is_active || y.status === 'ACTIVE');
        const initialYear = foundContext || fallbackActive;
        if (initialYear) {
          setSelectedYearId(initialYear.id);
        }
      }

      setCategories(catRes.data || []);

      const rateRow = rateRes.data?.[0];
      if (rateRow) {
        const parsedRate = Number(rateRow.rate_usd_to_htg || rateRow.rate);
        if (parsedRate > 0) setExchangeRate(parsedRate);
      }

      if (expensesRes.error) throw expensesRes.error;

      const sortedData = [...(expensesRes.data || [])].sort((a, b) => {
        const dateA = a.expense_date || a.created_at || '';
        const dateB = b.expense_date || b.created_at || '';
        if (dateB !== dateA) return dateB.localeCompare(dateA);
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
      setExpenses(sortedData);
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      console.error('Critical Registry Error:', err);
      setDbError('Accès au registre des charges interrompu.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    user?.school_id,
    effectiveCampusId,
    includeUntaggedCampus,
    selectedAcademicYearId,
    selectedAcademicYear?.id,
    activeAcademicYear?.id
  ]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Rafraîchissement automatique lors d'une mise à jour financière ailleurs dans l'application
  useEffect(() => {
    const handleFinanceUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (!detail?.schoolId || detail.schoolId === user?.school_id) {
        fetchData();
      }
    };
    window.addEventListener('edunova_finance_updated', handleFinanceUpdated);
    return () => window.removeEventListener('edunova_finance_updated', handleFinanceUpdated);
  }, [fetchData, user?.school_id]);

  // Raccourcis de plage de dates
  const applyQuickPeriod = (period: 'today' | 'week' | 'month' | 'year') => {
    const now = new Date();
    const todayStr = getLocalTodayString();
    if (activeQuickPeriod === period) {
      setStartDate('');
      setEndDate('');
      setActiveQuickPeriod('');
      return;
    }
    if (period === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (period === 'week') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const start = new Date(now.getFullYear(), now.getMonth(), diff);
      setStartDate(start.toLocaleDateString('en-CA'));
      setEndDate(todayStr);
    } else if (period === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(start.toLocaleDateString('en-CA'));
      setEndDate(todayStr);
    } else if (period === 'year') {
      if (selectedYearObj?.start_date) {
        setStartDate(toDateKey(selectedYearObj.start_date));
        setEndDate(selectedYearObj.end_date ? toDateKey(selectedYearObj.end_date) : todayStr);
      } else {
        const start = new Date(now.getFullYear(), 0, 1);
        setStartDate(start.toLocaleDateString('en-CA'));
        setEndDate(todayStr);
      }
    }
    setActiveQuickPeriod(period);
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() || selectedCategoryId !== 'all' || startDate || endDate
  );

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedCategoryId('all');
    setStartDate('');
    setEndDate('');
    setActiveQuickPeriod('');
  };

  const getExpenseEquivHTG = useCallback(
    (exp: any): number => {
      const storedEq = Number(exp?.amount_htg_equivalent);
      if (!Number.isNaN(storedEq) && storedEq > 0) return storedEq;
      const amt = Number(exp?.amount || 0);
      return exp?.currency === 'USD' ? amt * exchangeRate : amt;
    },
    [exchangeRate]
  );

  // Filtrage multi-tenant, campus, session, catégorie, plage de dates et recherche
  const filteredExpenses = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return expenses.filter((exp) => {
      // Session (aligné exactement sur FinanceHub : inclut legacy non tagué uniquement sur la session initiale/unique)
      const matchesYear =
        selectedYearId === 'all' ||
        exp.academic_year_id === selectedYearId ||
        (yearScope.allowUntaggedLegacy && !exp.academic_year_id);
      if (!matchesYear) return false;

      // Campus / Annexe (double garde côté client)
      if (effectiveCampusId) {
        const matchesCampus =
          exp.campus_id === effectiveCampusId || (includeUntaggedCampus && !exp.campus_id);
        if (!matchesCampus) return false;
      }

      // Catégorie
      if (selectedCategoryId === 'uncategorized') {
        if (exp.category_id) return false;
      } else if (selectedCategoryId !== 'all') {
        if (exp.category_id !== selectedCategoryId) return false;
      }

      // Plage de dates
      const expDateKey = toDateKey(exp.expense_date || exp.created_at);
      if (startDate && (!expDateKey || expDateKey < startDate)) return false;
      if (endDate && (!expDateKey || expDateKey > endDate)) return false;

      // Recherche texte
      if (query) {
        const haystack = [
          exp.label,
          exp.title,
          exp.category_ref?.label,
          exp.description,
          exp.beneficiary,
          exp.voucher_number,
          exp.payment_method,
          exp.id ? String(exp.id).slice(0, 8) : ''
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [
    expenses,
    searchTerm,
    selectedYearId,
    yearScope.allowUntaggedLegacy,
    effectiveCampusId,
    includeUntaggedCampus,
    selectedCategoryId,
    startDate,
    endDate
  ]);

  // Réconciliation & Audit de session / dates
  const reconciliation = useMemo(() => {
    let totalHTGEquiv = 0;
    let totalNativeHTG = 0;
    let totalNativeUSD = 0;
    let excludedCount = 0;
    let excludedEquivHTG = 0;
    let dateAlertCount = 0;
    let untaggedLegacyCount = 0;
    let otherYearCount = 0;
    const byCategory = new Map<string, { label: string; total: number; count: number }>();

    filteredExpenses.forEach((exp) => {
      const equiv = getExpenseEquivHTG(exp);
      const native = Number(exp.amount || 0);
      const rawDate = exp.expense_date || exp.created_at;

      if (selectedYearId !== 'all') {
        if (!exp.academic_year_id) untaggedLegacyCount += 1;
        else if (exp.academic_year_id !== selectedYearId) otherYearCount += 1;
      }

      const audit = getSessionDateAuditBadge(rawDate, selectedYearObj);
      if (audit.code !== 'IN_SESSION' && audit.code !== 'NO_SESSION') {
        dateAlertCount += 1;
      }

      if (isExpenseExcludedStatus(exp)) {
        excludedCount += 1;
        excludedEquivHTG += equiv;
      } else {
        totalHTGEquiv += equiv;
        if (exp.currency === 'USD') totalNativeUSD += native;
        else totalNativeHTG += native;

        const catLabel = exp.category_ref?.label || 'Non catégorisée';
        const existing = byCategory.get(catLabel);
        if (existing) {
          existing.total += equiv;
          existing.count += 1;
        } else {
          byCategory.set(catLabel, { label: catLabel, total: equiv, count: 1 });
        }
      }
    });

    const topCategories = Array.from(byCategory.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 3);

    return {
      totalHTGEquiv,
      totalNativeHTG,
      totalNativeUSD,
      excludedCount,
      excludedEquivHTG,
      dateAlertCount,
      untaggedLegacyCount,
      otherYearCount,
      topCategories
    };
  }, [filteredExpenses, getExpenseEquivHTG, selectedYearId, selectedYearObj]);

  // Statistiques par catégorie (pour l'onglet Référentiel des Charges, scoped sur session & campus courants)
  const categoryStats = useMemo(() => {
    const map = new Map<string, { count: number; totalHTGEquiv: number }>();
    expenses.forEach((exp) => {
      if (isExpenseExcludedStatus(exp)) return;
      const matchesYear =
        selectedYearId === 'all' ||
        exp.academic_year_id === selectedYearId ||
        (yearScope.allowUntaggedLegacy && !exp.academic_year_id);
      if (!matchesYear) return;
      if (effectiveCampusId) {
        const matchesCampus =
          exp.campus_id === effectiveCampusId || (includeUntaggedCampus && !exp.campus_id);
        if (!matchesCampus) return;
      }
      if (!exp.category_id) return;
      const cur = map.get(exp.category_id) || { count: 0, totalHTGEquiv: 0 };
      cur.count += 1;
      cur.totalHTGEquiv += getExpenseEquivHTG(exp);
      map.set(exp.category_id, cur);
    });
    return map;
  }, [expenses, selectedYearId, yearScope.allowUntaggedLegacy, effectiveCampusId, includeUntaggedCampus, getExpenseEquivHTG]);

  // Pagination
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedYearId, selectedCategoryId, startDate, endDate, selectedCampusFilterId, itemsPerPage]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredExpenses.length / itemsPerPage)),
    [filteredExpenses.length, itemsPerPage]
  );

  const paginatedExpenses = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredExpenses.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredExpenses, currentPage, itemsPerPage]);

  const pageSubtotalHTGEquiv = useMemo(() => {
    return paginatedExpenses
      .filter((exp) => !isExpenseExcludedStatus(exp))
      .reduce((sum, exp) => sum + getExpenseEquivHTG(exp), 0);
  }, [paginatedExpenses, getExpenseEquivHTG]);

  const handleDelete = async () => {
    if (!deleteCandidate) return;

    const expDate = deleteCandidate.expense_date
      ? String(deleteCandidate.expense_date).split('T')[0]
      : getLocalTodayString();
    const lockCheck = await isCashDateLocked(
      user.school_id,
      user.campus_id || deleteCandidate.campus_id || null,
      expDate
    );
    if (lockCheck.isLocked) {
      toast.error(`Suppression impossible : la caisse du ${formatShortDateFR(expDate)} est clôturée et verrouillée.`);
      return;
    }

    setIsDeleting(true);
    try {
      const { error } = await supabase
        .from('expenses')
        .delete()
        .eq('id', deleteCandidate.id)
        .eq('school_id', user.school_id);

      if (error) throw error;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'expense',
        entity_id: deleteCandidate.id,
        details: { amount: deleteCandidate.amount, label: deleteCandidate.label }
      });

      setExpenses((prev) => prev.filter((e) => e.id !== deleteCandidate.id));
      setDeleteCandidate(null);
      emitFinanceDataUpdated(user.school_id);
      toast.success('Dépense supprimée avec succès.');
    } catch (err: any) {
      toast.error('Erreur Cloud : ' + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExport = () => {
    if (filteredExpenses.length === 0) return;

    const headers = [
      'Date',
      'Session',
      'Reference',
      'Libelle',
      'Categorie',
      ...(hasMultipleCampuses ? ['Campus/Annexe'] : []),
      'Montant',
      'Devise',
      'Equiv. HTG',
      'Statut',
      'Observation'
    ];

    const escapeCsv = (val: any) =>
      `"${String(val ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

    const rows = filteredExpenses.map((e) => {
      const yrLabel = e.academic_year_id ? (yearsMap.get(e.academic_year_id)?.label || 'Autre') : 'Non définie';
      const ref = e.voucher_number || `EXP-${String(e.id || '').slice(0, 8).toUpperCase()}`;
      const statusLabel = isExpenseExcludedStatus(e) ? String(e.status || 'Annulé') : 'Validé';
      return [
        escapeCsv(e.expense_date || ''),
        escapeCsv(yrLabel),
        escapeCsv(ref),
        escapeCsv(e.label || ''),
        escapeCsv(e.category_ref?.label || 'Non catégorisée'),
        ...(hasMultipleCampuses ? [escapeCsv(getCampusName(e.campus_id))] : []),
        escapeCsv(e.amount || 0),
        escapeCsv(e.currency || 'HTG'),
        escapeCsv(Math.round(getExpenseEquivHTG(e))),
        escapeCsv(statusLabel),
        escapeCsv(e.description || '')
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const sessionLabel = selectedYearObj?.label || 'Globale';
    const safeSchool = (school?.name || 'etablissement').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.href = url;
    link.download = `Audit_Depenses_${safeSchool}_${sessionLabel}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    AuditLogger.log({
      school_id: user.school_id,
      user_id: user.id,
      action: 'EXPORT',
      entity_type: 'expense',
      details: { format: 'CSV', count: filteredExpenses.length, session: sessionLabel }
    });
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm.label.trim()) return;
    setIsSavingCategory(true);
    try {
      if (editingCategory) {
        const { error } = await supabase
          .from('expense_categories')
          .update({ label: categoryForm.label.trim(), icon: categoryForm.icon })
          .eq('id', editingCategory.id)
          .eq('school_id', user.school_id);
        if (error) throw error;
        toast.success('Catégorie mise à jour.');
      } else {
        const { error } = await supabase
          .from('expense_categories')
          .insert([{
            school_id: user.school_id,
            label: categoryForm.label.trim(),
            icon: categoryForm.icon
          }]);
        if (error) throw error;
        toast.success('Catégorie ajoutée.');
      }
      setShowCategoryModal(false);
      setEditingCategory(null);
      setCategoryForm({ label: '', icon: 'Tag' });
      fetchData();
    } catch (err: any) {
      toast.error('Erreur : ' + err.message);
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCategoryCandidate) return;
    setIsDeletingCategory(true);
    try {
      const { error } = await supabase
        .from('expense_categories')
        .delete()
        .eq('id', deleteCategoryCandidate.id)
        .eq('school_id', user.school_id);
      if (error) throw error;
      toast.success('Catégorie supprimée.');
      setDeleteCategoryCandidate(null);
      fetchData();
    } catch (err: any) {
      toast.error('Erreur : ' + err.message);
    } finally {
      setIsDeletingCategory(false);
    }
  };

  const hasUsd = reconciliation.totalNativeUSD > 0;
  const formattedTotalHTG = Math.round(reconciliation.totalHTGEquiv) > 0
    ? `-${fmtNum(reconciliation.totalHTGEquiv)}`
    : '0';

  return (
    <div className="space-y-3 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12 px-2 sm:px-0">
      {/* ENTÊTE OFFICIEL POUR IMPRESSION */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-black uppercase text-slate-900">
              {school?.name || 'Établissement'} — Audit des Dépenses
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              {activeCampusLabel} • {selectedYearObj ? `Session ${selectedYearObj.label}` : 'Toutes les sessions'}
              {(startDate || endDate)
                ? ` • Période : ${startDate ? formatShortDateFR(startDate) : '…'} au ${endDate ? formatShortDateFR(endDate) : '…'}`
                : ''}
            </p>
          </div>
          <div className="text-right text-xs">
            <p className="font-bold text-slate-900">Édité le {new Date().toLocaleDateString('fr-FR')}</p>
            <p className="font-mono font-black text-rose-700 mt-1 tabular-nums">
              Total Décaissé : {formattedTotalHTG} HTG{hasUsd ? ' eq.' : ''}
            </p>
            {hasUsd && (
              <p className="text-[10px] text-slate-600 font-mono">
                {fmtNum(reconciliation.totalNativeHTG)} HTG + {fmtNum(reconciliation.totalNativeUSD, 2)} USD
              </p>
            )}
          </div>
        </div>
      </div>

      {/* PANNEAU DE CONTRÔLE COMPACT & UNIFIÉ */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-visible relative z-20 print:hidden">
        {/* Entête sombre compact avec KPI */}
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-t-2xl">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-rose-300 font-bold text-[10px] uppercase tracking-wider flex-wrap">
              <TrendingDown size={13} className="text-rose-400 shrink-0" />
              <span>Décaissements</span>
              <span className="text-slate-600">•</span>
              <span className="inline-flex items-center gap-1 bg-rose-500/20 text-rose-100 text-[10px] px-2 py-0.5 rounded-full border border-rose-400/30 font-extrabold">
                <Building2 size={10} className="shrink-0" />
                {activeCampusLabel}
              </span>
              {selectedYearObj && (
                <>
                  <span className="text-slate-600">•</span>
                  <span className="text-emerald-300 font-extrabold">{selectedYearObj.label}</span>
                </>
              )}
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight">
                Audit des Dépenses
              </h2>
              <span className="text-[11px] font-semibold text-slate-400 truncate">
                {school?.name || 'Établissement'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0 flex-wrap">
            <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10">
              <div className="p-2 bg-rose-500/20 text-rose-300 rounded-lg border border-rose-500/30">
                <Wallet size={17} />
              </div>
              <div className="text-right">
                <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                  Total Décaissements
                </p>
                <p className={`text-lg sm:text-xl font-black font-mono tracking-tight tabular-nums leading-tight mt-0.5 ${Math.round(reconciliation.totalHTGEquiv) > 0 ? 'text-rose-400' : 'text-slate-200'}`}>
                  {formattedTotalHTG}{' '}
                  <span className="text-[11px] text-rose-300/90 font-bold font-sans">
                    HTG{hasUsd ? ' eq.' : ''}
                  </span>
                </p>
                {hasUsd && (
                  <p className="text-[10px] font-bold text-blue-200 tabular-nums mt-0.5">
                    {fmtNum(reconciliation.totalNativeHTG)} HTG + {fmtNum(reconciliation.totalNativeUSD, 2)} USD
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Barre d'onglets intégrée + actions rapides */}
        <div className="px-3 sm:px-3.5 py-2 bg-slate-50/90 border-b border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-slate-200/60 p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'list'
                  ? 'bg-white text-rose-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet size={13} />
              <span>Journal des Dépenses</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                activeTab === 'list' ? 'bg-rose-50 text-rose-700' : 'bg-slate-300/60 text-slate-700'
              }`}>
                {filteredExpenses.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'categories'
                  ? 'bg-white text-rose-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tag size={13} />
              <span>Référentiel des Charges</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                activeTab === 'categories' ? 'bg-rose-50 text-rose-700' : 'bg-slate-300/60 text-slate-700'
              }`}>
                {categories.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {activeTab === 'list' && (
              <>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={filteredExpenses.length === 0}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px] rounded-lg flex items-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer"
                  title="Exporter en CSV"
                >
                  <FileSpreadsheet size={13} className="text-emerald-600" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={filteredExpenses.length === 0}
                  className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] rounded-lg flex items-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer"
                  title="Imprimer le registre"
                >
                  <Printer size={13} />
                  <span>Imprimer</span>
                </button>
                <Link
                  to="/economat/depenses/ajouter"
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] rounded-lg flex items-center gap-1.5 transition-all shadow-xs active:scale-95 whitespace-nowrap"
                >
                  <Plus size={14} />
                  <span>Nouvelle Charge</span>
                </Link>
              </>
            )}
            {activeTab === 'categories' && (
              <button
                type="button"
                onClick={() => {
                  setEditingCategory(null);
                  setCategoryForm({ label: '', icon: 'Tag' });
                  setShowCategoryModal(true);
                }}
                className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg font-bold text-[11px] flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus size={14} />
                <span>Nouvelle Catégorie</span>
              </button>
            )}
          </div>
        </div>

        {/* Filtres compacts (Journal des Dépenses uniquement) */}
        {activeTab === 'list' && (
          <div className="p-3 sm:p-3.5 bg-white space-y-2.5 rounded-b-2xl overflow-visible">
            {/* Ligne 1 : Recherche */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 relative group min-w-0">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 group-focus-within:text-rose-600 transition-colors">
                  <Search size={15} />
                </div>
                <input
                  type="text"
                  placeholder="Rechercher par libellé, catégorie, n° pièce, bénéficiaire ou note..."
                  className="w-full pl-9 pr-8 py-2 bg-slate-50/70 border border-slate-200/90 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15 transition-all"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                    aria-label="Effacer la recherche"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-3 py-2 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw size={12} />
                  <span>Réinitialiser</span>
                </button>
              )}
            </div>

            {/* Ligne 2 : Session, Catégorie, Campus (si multi-campus autorisé) */}
            <div className={`grid grid-cols-1 ${userCanAccessAllCampuses && hasMultipleCampuses ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5 pt-2 border-t border-slate-100`}>
              <div className="space-y-1 min-w-0">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                  <Calendar size={11} className="text-rose-600 shrink-0" />
                  {academicYearLabel}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYearId}
                  onSelectYear={(yearId) => setSelectedYearId(yearId)}
                  allowAll={true}
                  allLabel="Toutes les sessions"
                  variant="field"
                  size="sm"
                  colorScheme="rose"
                  className="w-full"
                />
              </div>

              <div className="space-y-1 min-w-0">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                  <Tag size={11} className="text-rose-600 shrink-0" />
                  Catégorie de Charge
                </label>
                <SelectPill
                  options={categoryOptions}
                  value={selectedCategoryId}
                  onChange={(val) => setSelectedCategoryId(val)}
                  variant="field"
                  size="sm"
                  colorScheme="rose"
                  icon={Tag}
                  className="w-full"
                />
              </div>

              {userCanAccessAllCampuses && hasMultipleCampuses && (
                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                    <Building2 size={11} className="text-rose-600 shrink-0" />
                    Campus / Annexe
                  </label>
                  <SelectPill
                    options={campusOptions}
                    value={selectedCampusFilterId}
                    onChange={(val) => setSelectedCampusFilterId(val)}
                    variant="field"
                    size="sm"
                    colorScheme="rose"
                    icon={Building2}
                    className="w-full"
                  />
                </div>
              )}
            </div>

            {/* Ligne 3 : Plage de dates large & lisible + raccourcis rapides */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-end pt-2 border-t border-slate-100">
              <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 block">
                    Du (Date début)
                  </label>
                  <DatePickerPill
                    selectedDate={startDate}
                    onSelectDate={(d) => {
                      setStartDate(d);
                      setActiveQuickPeriod('');
                    }}
                    placeholder="Date début"
                    variant="field"
                    size="sm"
                    colorScheme="rose"
                    clearable={true}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 block">
                    Au (Date fin)
                  </label>
                  <DatePickerPill
                    selectedDate={endDate}
                    onSelectDate={(d) => {
                      setEndDate(d);
                      setActiveQuickPeriod('');
                    }}
                    placeholder="Date fin"
                    variant="field"
                    size="sm"
                    colorScheme="rose"
                    clearable={true}
                    className="w-full"
                    dropdownAlign="right"
                  />
                </div>
              </div>

              <div className="xl:col-span-5 flex items-center justify-between xl:justify-end gap-1.5 flex-wrap">
                <div className="inline-flex items-center gap-1 flex-wrap">
                  {([
                    { key: 'today', label: "Aujourd'hui" },
                    { key: 'week', label: 'Semaine' },
                    { key: 'month', label: 'Mois' },
                    { key: 'year', label: 'Année' }
                  ] as const).map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyQuickPeriod(p.key)}
                      className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        activeQuickPeriod === p.key
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={fetchData}
                  className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Actualiser les données"
                >
                  <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                  <span>Actualiser</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {dbError && (
        <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{dbError}</span>
        </div>
      )}

      {activeTab === 'list' ? (
        <>
          {/* BANDEAU DE CHRONOLOGIE DE SESSION & RÉCONCILIATION */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-[11px] print:hidden">
            <div className="flex items-center gap-2 flex-wrap text-slate-600">
              <span className="inline-flex items-center gap-1 font-extrabold text-slate-800">
                <CalendarClock size={13} className="text-rose-600" />
                {selectedYearObj ? selectedYearObj.label : 'Toutes les sessions'}
              </span>
              {selectedYearObj && (
                <>
                  <span className="text-slate-300">|</span>
                  <span>Créée : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.created_at)}</strong></span>
                  <span className="text-slate-300">•</span>
                  <span>Début : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.start_date)}</strong></span>
                  <span className="text-slate-300">•</span>
                  <span>Fin : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.end_date)}</strong></span>
                </>
              )}
              {hasUsd && (
                <>
                  <span className="text-slate-300">|</span>
                  <span>Taux : <strong className="font-mono text-slate-800 tabular-nums">1 USD = {fmtNum(exchangeRate, 2)} HTG</strong></span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {reconciliation.topCategories.map((cat) => (
                <span
                  key={cat.label}
                  className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 font-bold tabular-nums"
                >
                  {cat.label} : {fmtNum(cat.total)} HTG
                </span>
              ))}
              {reconciliation.excludedCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-bold tabular-nums">
                  Hors total ({reconciliation.excludedCount}) : {fmtNum(reconciliation.excludedEquivHTG)} HTG
                </span>
              )}
              {reconciliation.dateAlertCount > 0 && (
                <span
                  className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold tabular-nums inline-flex items-center gap-1"
                  title="Dépenses datées avant création, avant rentrée ou après clôture de la session"
                >
                  <AlertTriangle size={11} /> {reconciliation.dateAlertCount} alerte{reconciliation.dateAlertCount > 1 ? 's' : ''} date
                </span>
              )}
              {reconciliation.untaggedLegacyCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 font-bold tabular-nums">
                  {reconciliation.untaggedLegacyCount} sans session
                </span>
              )}
              {reconciliation.otherYearCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-bold tabular-nums">
                  {reconciliation.otherYearCount} autre session
                </span>
              )}
            </div>
          </div>

          {/* TABLEAU DES DÉPENSES */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden print:shadow-none print:border-none">
            <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg shrink-0">
                  <FileSpreadsheet size={15} />
                </div>
                <h3 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                  Journal des charges détaillées
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black tabular-nums">
                  {filteredExpenses.length}
                </span>
                {filteredExpenses.length > 0 && (
                  <span className="hidden sm:inline text-[11px] font-semibold text-slate-500">
                    ({Math.min((currentPage - 1) * itemsPerPage + 1, filteredExpenses.length)}–{Math.min(currentPage * itemsPerPage, filteredExpenses.length)})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider hidden sm:inline">
                  Lignes :
                </span>
                <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                  {[10, 15, 25, 50].map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setItemsPerPage(size)}
                      className={`px-2 py-0.5 text-[11px] font-bold rounded-md transition-all cursor-pointer tabular-nums ${
                        itemsPerPage === size
                          ? 'bg-rose-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loading ? (
              <div className="py-6">
                <FluidLoadingState
                  message="Chargement du journal des dépenses..."
                  subtext="Synchronisation multi-session et contrôle d'audit..."
                />
                <SkeletonTable rows={5} />
              </div>
            ) : (
              <>
                {/* VUE MOBILE COMPACTE */}
                <div className="block md:hidden divide-y divide-slate-100">
                  {paginatedExpenses.map((expense) => {
                    const rawDate = expense.expense_date || expense.created_at;
                    const dateAudit = getSessionDateAuditBadge(rawDate, selectedYearObj);
                    const excluded = isExpenseExcludedStatus(expense);
                    const yrLabel = expense.academic_year_id ? (yearsMap.get(expense.academic_year_id)?.label || '') : 'Sans session';
                    const equivHTG = getExpenseEquivHTG(expense);

                    return (
                      <div key={expense.id} className={`p-3.5 space-y-2 ${excluded ? 'bg-slate-50/80 opacity-75' : 'hover:bg-slate-50/70'} transition-colors`}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                            <Calendar size={12} className="text-slate-400" />
                            <span>{formatShortDateFR(rawDate)}</span>
                            {dateAudit.code !== 'IN_SESSION' && dateAudit.code !== 'NO_SESSION' && (
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${dateAudit.badgeClass}`} title={dateAudit.tooltip}>
                                {dateAudit.label}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-black uppercase tracking-tight bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200/70">
                            {expense.category_ref?.label || 'Non catégorisée'}
                          </span>
                        </div>

                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 leading-snug">{expense.label}</p>
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                              {expense.voucher_number && (
                                <span className="text-[10px] font-mono font-bold text-slate-500">
                                  {expense.voucher_number}
                                </span>
                              )}
                              {selectedYearId === 'all' && yrLabel && (
                                <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                  {yrLabel}
                                </span>
                              )}
                              {hasMultipleCampuses && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-500">
                                  <Building2 size={10} className="text-slate-400" />
                                  {getCampusName(expense.campus_id)}
                                </span>
                              )}
                              {excluded && (
                                <span className="text-[9.5px] font-black px-1.5 py-0.2 rounded bg-slate-200 text-slate-700">
                                  {expense.status}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right whitespace-nowrap shrink-0">
                            <p className={`text-sm font-black font-mono tabular-nums tracking-tight ${excluded ? 'text-slate-400 line-through' : 'text-rose-600'}`}>
                              -{fmtNum(expense.amount, expense.currency === 'USD' ? 2 : 0)}{' '}
                              <span className="text-[10px] font-sans font-bold">{expense.currency || 'HTG'}</span>
                            </p>
                            {expense.currency === 'USD' && (
                              <p className="text-[10px] font-semibold text-slate-400 tabular-nums">
                                ≈ {fmtNum(equivHTG)} HTG
                              </p>
                            )}
                          </div>
                        </div>

                        {expense.description && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                            <p className="text-[11px] text-slate-500 truncate flex-1">{expense.description}</p>
                            <button
                              type="button"
                              onClick={() => setSelectedExpenseForNote(expense)}
                              className="text-[10px] font-bold text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                            >
                              <Eye size={12} />
                              <span>Lire</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100/70 print:hidden">
                          <button
                            type="button"
                            onClick={() => navigate(`/economat/depenses/modifier/${expense.id}`)}
                            className="px-2.5 py-1 text-[11px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 size={12} />
                            <span>Modifier</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteCandidate(expense)}
                            className="px-2.5 py-1 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={12} />
                            <span>Supprimer</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredExpenses.length === 0 && (
                    <div className="py-12 px-4 text-center">
                      <AlertCircle size={28} className="mx-auto text-slate-300 mb-2" />
                      <p className="text-xs font-bold text-slate-600">Aucune dépense enregistrée pour ces critères</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Ajustez les filtres ou cliquez sur « Nouvelle Charge » pour enregistrer un décaissement.
                      </p>
                    </div>
                  )}
                </div>

                {/* VUE TABLEAU DESKTOP & TABLETTE */}
                <div className="hidden md:block overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left min-w-[780px]">
                    <thead>
                      <tr className="bg-slate-900 text-white text-[10.5px] font-black uppercase tracking-wider border-b border-slate-800">
                        <th scope="col" className="px-3 py-2.5 w-10 text-center">N°</th>
                        <th scope="col" className="px-3 py-2.5">Date</th>
                        <th scope="col" className="px-3 py-2.5">Détails de la Charge</th>
                        {hasMultipleCampuses && <th scope="col" className="px-3 py-2.5">Campus</th>}
                        <th scope="col" className="px-3 py-2.5 text-right">Montant</th>
                        <th scope="col" className="px-3 py-2.5">Note d'Audit</th>
                        <th scope="col" className="px-3 py-2.5 text-center print:hidden">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedExpenses.map((expense, idx) => {
                        const rowNumber = (currentPage - 1) * itemsPerPage + idx + 1;
                        const rawDate = expense.expense_date || expense.created_at;
                        const dateAudit = getSessionDateAuditBadge(rawDate, selectedYearObj);
                        const excluded = isExpenseExcludedStatus(expense);
                        const yrLabel = expense.academic_year_id ? (yearsMap.get(expense.academic_year_id)?.label || '') : 'Sans session';
                        const equivHTG = getExpenseEquivHTG(expense);

                        return (
                          <tr
                            key={expense.id}
                            className={`group transition-colors duration-150 ${excluded ? 'bg-slate-50/80 opacity-75' : 'hover:bg-slate-50/80'}`}
                          >
                            <td className="px-3 py-2.5 text-center text-[11px] font-bold text-slate-400 tabular-nums">
                              {rowNumber}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 tabular-nums">
                                <Calendar size={12} className="text-slate-400 shrink-0" />
                                <span>{formatShortDateFR(rawDate)}</span>
                              </div>
                              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                {dateAudit.code !== 'IN_SESSION' && dateAudit.code !== 'NO_SESSION' && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${dateAudit.badgeClass}`}
                                    title={dateAudit.tooltip}
                                  >
                                    <AlertTriangle size={9} />
                                    {dateAudit.label}
                                  </span>
                                )}
                                {selectedYearId === 'all' && yrLabel && (
                                  <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                    {yrLabel}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-xs font-bold text-slate-900 leading-snug">{expense.label}</p>
                                {excluded && (
                                  <span className="text-[9.5px] font-black uppercase px-1.5 py-0.2 rounded bg-slate-200 text-slate-700">
                                    {expense.status}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tight bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200/60">
                                  {expense.category_ref?.label || 'Non catégorisée'}
                                </span>
                                {expense.voucher_number && (
                                  <span className="text-[10px] font-mono font-semibold text-slate-500">
                                    {expense.voucher_number}
                                  </span>
                                )}
                                {expense.beneficiary && (
                                  <span className="text-[10px] font-medium text-slate-500">
                                    • {expense.beneficiary}
                                  </span>
                                )}
                                {expense.payment_method && (
                                  <span className="text-[10px] font-medium text-slate-500">
                                    • {expense.payment_method}
                                  </span>
                                )}
                              </div>
                            </td>
                            {hasMultipleCampuses && (
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md text-[11px] font-bold border border-slate-200/80">
                                  <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                                  {getCampusName(expense.campus_id)}
                                </span>
                              </td>
                            )}
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <p className={`text-sm font-black font-mono tabular-nums tracking-tight ${excluded ? 'text-slate-400 line-through' : 'text-rose-600'}`}>
                                -{fmtNum(expense.amount, expense.currency === 'USD' ? 2 : 0)}{' '}
                                <span className="text-[10px] font-sans font-bold">{expense.currency || 'HTG'}</span>
                              </p>
                              {expense.currency === 'USD' && (
                                <p className="text-[10px] font-semibold text-slate-400 tabular-nums">
                                  ≈ {fmtNum(equivHTG)} HTG
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {expense.description ? (
                                <div className="flex items-center gap-1.5 max-w-[210px]">
                                  <span className="text-xs text-slate-600 truncate" title={expense.description}>
                                    {expense.description}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedExpenseForNote(expense)}
                                    className="text-slate-400 hover:text-rose-600 p-1 rounded-md transition-colors cursor-pointer shrink-0 print:hidden"
                                    title="Lire la note complète"
                                  >
                                    <Eye size={13} />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">Aucune note</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 print:hidden">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/economat/depenses/modifier/${expense.id}`)}
                                  className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                                  title="Modifier"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteCandidate(expense)}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredExpenses.length === 0 && (
                        <tr>
                          <td colSpan={hasMultipleCampuses ? 7 : 6} className="py-14 text-center">
                            <AlertCircle size={28} className="mx-auto text-slate-300 mb-2" />
                            <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                              Aucune dépense enregistrée pour ces critères
                            </p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* BARRE DE SOUS-TOTAL */}
                {filteredExpenses.length > 0 && (
                  <div className="px-4 py-2 bg-slate-50/90 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="text-slate-600 font-semibold tabular-nums">
                      Sous-total page :{' '}
                      <strong className="font-mono text-slate-900">
                        {Math.round(pageSubtotalHTGEquiv) > 0 ? `-${fmtNum(pageSubtotalHTGEquiv)}` : '0'} HTG
                      </strong>
                    </div>
                    <div className="text-slate-700 font-bold tabular-nums">
                      Total validé filtré :{' '}
                      <strong className="font-mono text-rose-700">
                        {formattedTotalHTG} HTG{hasUsd ? ' eq.' : ''}
                      </strong>
                    </div>
                  </div>
                )}

                {/* PAGINATION */}
                {totalPages > 1 && (
                  <div className="p-2.5 sm:px-4 bg-white border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-2 print:hidden">
                    <p className="text-[11px] font-semibold text-slate-600">
                      Page <span className="font-bold text-slate-900">{currentPage}</span> sur{' '}
                      <span className="font-bold text-slate-900">{totalPages}</span>
                    </p>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCurrentPage(1)}
                        disabled={currentPage === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
                        title="Première page"
                      >
                        <ChevronsLeft size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
                        title="Page précédente"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <div className="flex items-center gap-1 mx-0.5">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter((page) => totalPages <= 7 || page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)
                          .reduce<(number | string)[]>((acc, page, index, arr) => {
                            if (index > 0 && page - (arr[index - 1] as number) > 1) acc.push('...');
                            acc.push(page);
                            return acc;
                          }, [])
                          .map((item, idx) =>
                            typeof item === 'string' ? (
                              <span key={`ellipsis-${idx}`} className="px-1.5 text-xs font-bold text-slate-400">
                                ...
                              </span>
                            ) : (
                              <button
                                key={item}
                                type="button"
                                onClick={() => setCurrentPage(item)}
                                className={`w-7 h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                  currentPage === item
                                    ? 'bg-rose-600 text-white shadow-xs'
                                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
                        title="Page suivante"
                      >
                        <ChevronRight size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage(totalPages)}
                        disabled={currentPage === totalPages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
                        title="Dernière page"
                      >
                        <ChevronsRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        /* ONGLET RÉFÉRENTIEL DES CHARGES */
        <div className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-700 font-bold">
              <Layers size={14} className="text-rose-600" />
              <span>
                {categories.length} catégorie{categories.length > 1 ? 's' : ''} •{' '}
                <span className="text-slate-500 font-semibold">
                  {selectedYearObj ? `Session ${selectedYearObj.label}` : 'Toutes les sessions'}
                </span>
              </span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">{activeCampusLabel}</span>
          </div>

          {categories.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
              <Tag size={28} className="mx-auto text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-700">Aucune catégorie configurée</p>
              <button
                type="button"
                onClick={() => {
                  setEditingCategory(null);
                  setCategoryForm({ label: '', icon: 'Tag' });
                  setShowCategoryModal(true);
                }}
                className="mt-3 px-3.5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} />
                <span>Créer la première catégorie</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {categories.map((cat) => {
                const stats = categoryStats.get(cat.id) || { count: 0, totalHTGEquiv: 0 };
                return (
                  <div
                    key={cat.id}
                    className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3 group hover:border-rose-300 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 bg-slate-100 text-slate-700 rounded-lg flex items-center justify-center group-hover:bg-rose-50 group-hover:text-rose-600 transition-colors shrink-0">
                        <Tag size={16} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-xs truncate">{cat.label}</h4>
                        <p className="text-[10.5px] font-semibold text-slate-500 tabular-nums mt-0.5">
                          {stats.count} charge{stats.count > 1 ? 's' : ''}
                          {stats.totalHTGEquiv > 0 && (
                            <>
                              {' '}• <span className="text-rose-600 font-mono font-bold">-{fmtNum(stats.totalHTGEquiv)} HTG</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(cat);
                          setCategoryForm({ label: cat.label, icon: cat.icon || 'Tag' });
                          setShowCategoryModal(true);
                        }}
                        className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg cursor-pointer transition-colors"
                        title="Modifier"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteCategoryCandidate(cat)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                        title="Supprimer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL CATÉGORIE */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-950 tracking-tight">
                  {editingCategory ? 'Modifier la Catégorie' : 'Nouvelle Catégorie'}
                </h3>
                <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  Référentiel {school?.name || 'de l’établissement'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-800 ml-0.5 block">Libellé de la catégorie</label>
                <input
                  type="text"
                  required
                  placeholder="Ex : Électricité, Entretien, Fournitures..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-950 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all"
                  value={categoryForm.label}
                  onChange={(e) => setCategoryForm({ ...categoryForm, label: e.target.value })}
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className="flex-1 py-2 text-xs font-bold text-slate-700 border border-slate-300 bg-slate-50 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSavingCategory}
                  className="flex-1 py-2 bg-rose-600 text-white rounded-xl font-bold text-xs hover:bg-rose-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSavingCategory ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
                  <span>{editingCategory ? 'Mettre à jour' : 'Enregistrer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL NOTE D'AUDIT */}
      {selectedExpenseForNote && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                  <FileText size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Note d'Audit &amp; Justificatif</h3>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    {formatShortDateFR(selectedExpenseForNote.expense_date || selectedExpenseForNote.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedExpenseForNote(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900 truncate">{selectedExpenseForNote.label}</span>
                <span className="font-mono font-bold text-rose-600 shrink-0 tabular-nums">
                  -{fmtNum(selectedExpenseForNote.amount, selectedExpenseForNote.currency === 'USD' ? 2 : 0)}{' '}
                  {selectedExpenseForNote.currency || 'HTG'}
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-700 leading-relaxed max-h-60 overflow-y-auto whitespace-pre-wrap">
                {selectedExpenseForNote.description || 'Aucune note enregistrée pour cette dépense.'}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedExpenseForNote(null)}
                  className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-all cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMATION SUPPRESSION DÉPENSE */}
      <Modal
        isOpen={!!deleteCandidate}
        onClose={() => setDeleteCandidate(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
        type="danger"
        title="Supprimer cette dépense"
        message={`Confirmez-vous la suppression de « ${deleteCandidate?.label || ''} » (${fmtNum(deleteCandidate?.amount || 0, deleteCandidate?.currency === 'USD' ? 2 : 0)} ${deleteCandidate?.currency || 'HTG'}) ?`}
        confirmLabel="Supprimer"
      />

      {/* MODAL CONFIRMATION SUPPRESSION CATÉGORIE (remplace window.confirm) */}
      <Modal
        isOpen={!!deleteCategoryCandidate}
        onClose={() => setDeleteCategoryCandidate(null)}
        onConfirm={handleConfirmDeleteCategory}
        isLoading={isDeletingCategory}
        type="danger"
        title="Supprimer cette catégorie"
        message={`Voulez-vous vraiment supprimer « ${deleteCategoryCandidate?.label || ''} » ? Les dépenses associées seront conservées sans catégorie.`}
        confirmLabel="Supprimer"
      />
    </div>
  );
};

export default ExpensesView;