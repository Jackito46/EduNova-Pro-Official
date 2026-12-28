import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { z } from 'zod';
import {
  Search,
  RefreshCcw,
  UserCheck,
  DollarSign,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  X,
  Sparkles,
  ShieldAlert,
  Loader2,
  Building2,
  FileSpreadsheet,
  Trash2,
  Award,
  Users,
  TrendingDown,
  Layers,
  Edit3,
  GraduationCap,
  Printer,
  Check,
  FileText,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { useSchool } from '../contexts/SchoolContext';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import { AuditLogger } from '../utils/auditLogger';
import {
  canAccessAllCampuses as checkCanAccessAllCampuses,
  isSchoolExecutiveRole,
  resolveEffectiveCampusId,
  shouldIncludeUntaggedCampusRows,
} from '../utils/campusScope';
import { isPaymentCompleted } from '../src/utils/payment';
import { formatStudentName } from '../utils/formatters';
import Modal from './Modal';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { SelectPill } from './SelectPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { AcademicSessionPill } from './AcademicSessionPill';
import { TablePagination } from './TablePagination';
import { useSecurity } from './SecurityGuard';
import { appendSecuritySheet } from '../utils/excelWatermark';
import {
  getAcademicYearScope,
  getStudentYearDiscount,
  saveYearDiscountMetadata,
  sortAcademicYearsChronologically,
  isAcademicYearBefore,
  emitFinanceDataUpdated,
} from '../utils/academicYearScope';

const discountSchema = z.object({
  category: z.string().min(1, 'Sélectionnez un motif de réévaluation'),
  scholarshipRegime: z.enum(['standard', 'complete']),
  customAmount: z.number().min(0, 'Le montant ne peut pas être négatif').optional(),
  targetType: z.enum(['student', 'class', 'school']),
});

export type ScholarshipRegime = 'standard' | 'complete';

export interface DiscountCategoryItem {
  id: string;
  label: string;
  value: number;
  group: 'scholarship' | 'discount' | 'custom' | 'reset';
  groupLabel: string;
  badge: string;
  description: string;
}

const getDiscountCategories = (regime: ScholarshipRegime): DiscountCategoryItem[] => {
  if (regime === 'complete') {
    return [
      {
        id: 'excellence',
        label: "Bourse d'Excellence Intégrale (100% Contrat Global)",
        value: 100,
        group: 'scholarship',
        groupLabel: 'Bourses',
        badge: '100% Global',
        description: 'Scolarité + frais obligatoires exonérés',
      },
      {
        id: 'social',
        label: 'Prise en Charge Sociale Totale (100% Contrat Global)',
        value: 100,
        group: 'scholarship',
        groupLabel: 'Bourses',
        badge: '100% Social',
        description: 'Aide sociale ou parrainage intégral',
      },
      {
        id: 'social_partial',
        label: 'Prise en Charge Sociale Partielle (50% Contrat Global)',
        value: 50,
        group: 'scholarship',
        groupLabel: 'Bourses',
        badge: '50% Social',
        description: '50% du contrat scolaire pris en charge',
      },
      {
        id: 'staff',
        label: 'Avantage Collaborateur Complet (50% Contrat Global)',
        value: 50,
        group: 'discount',
        groupLabel: 'Réductions',
        badge: '50% Personnel',
        description: 'Tarif personnel sur le contrat global',
      },
      {
        id: 'custom',
        label: 'Ajustement Spécial Forfaitaire (HTG)',
        value: 0,
        group: 'custom',
        groupLabel: 'Forfaitaire',
        badge: 'Fixe HTG',
        description: 'Déduction fixe en Gourdes',
      },
      {
        id: 'reset',
        label: 'Rétablir Tarif Plein Standard (0 HTG)',
        value: 0,
        group: 'reset',
        groupLabel: 'Plein Tarif',
        badge: 'Tarif Plein',
        description: 'Annule toute exonération active',
      },
    ];
  }

  return [
    {
      id: 'excellence',
      label: "Bourse d'Excellence (100% Scolarité)",
      value: 100,
      group: 'scholarship',
      groupLabel: 'Bourses',
      badge: '100% Scolarité',
      description: 'Exonération totale de la scolarité',
    },
    {
      id: 'social',
      label: "Bourse d'Appui Social / Partenariat (25% Scolarité)",
      value: 25,
      group: 'scholarship',
      groupLabel: 'Bourses',
      badge: '25% Social',
      description: 'Allègement pour motif social',
    },
    {
      id: 'sibling',
      label: 'Réduction Fratrie (15% Scolarité)',
      value: 15,
      group: 'discount',
      groupLabel: 'Réductions',
      badge: '15% Fratrie',
      description: 'Remise accordée à une fratrie',
    },
    {
      id: 'staff',
      label: 'Avantage Collaborateur (50% Scolarité)',
      value: 50,
      group: 'discount',
      groupLabel: 'Réductions',
      badge: '50% Personnel',
      description: 'Enfants de collaborateurs / enseignants',
    },
    {
      id: 'custom',
      label: 'Ajustement Spécial Forfaitaire (HTG)',
      value: 0,
      group: 'custom',
      groupLabel: 'Forfaitaire',
      badge: 'Fixe HTG',
      description: 'Déduction fixe en Gourdes',
    },
    {
      id: 'reset',
      label: 'Rétablir Tarif Plein Standard (0 HTG)',
      value: 0,
      group: 'reset',
      groupLabel: 'Plein Tarif',
      badge: 'Tarif Plein',
      description: 'Annule toute exonération active',
    },
  ];
};

type TargetType = 'student' | 'class' | 'school';
type ViewTab = 'form' | 'register' | 'report';
type SearchEnrollmentFilter = 'all' | 'enrolled' | 'reenrolled';

const isEnrollmentCancelled = (e: any): boolean => {
  const st = String(e?.status || '').toUpperCase();
  return st === 'ANNULE' || st === 'ANNULÉ' || st === 'CANCELLED';
};

const normalizeSearchText = (value?: string | null): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const formatSignedDiscount = (amount: number): string => {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return safe > 0 ? `-${safe.toLocaleString()}` : '0';
};

const DiscountManagementView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const {
    school,
    terminology,
    currentCampusId,
    campuses,
    activeAcademicYear,
    selectedAcademicYear,
  } = useSchool();
  const { ipAddress } = useSecurity();

  const hasMultipleCampuses = Array.isArray(campuses) && campuses.length > 1;
  const canSwitchCampus = checkCanAccessAllCampuses(user, campuses);
  const lockedCampusId = !canSwitchCampus ? (user.campus_id || null) : null;

  const [activeTab, setActiveTab] = useState<ViewTab>('form');
  const [targetType, setTargetType] = useState<TargetType>('student');

  // Single authoritative campus filter synchronized across all 3 tabs
  const [selectedCampusFilterId, setSelectedCampusFilterId] = useState<string>(
    lockedCampusId || currentCampusId || 'all'
  );

  // Independent session selector (initialized from global context)
  const [allYears, setAllYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>(
    selectedAcademicYear?.id || activeAcademicYear?.id || ''
  );
  const [schoolSettings, setSchoolSettings] = useState<any>(null);

  useEffect(() => {
    if (lockedCampusId) {
      setSelectedCampusFilterId(lockedCampusId);
    } else if (canSwitchCampus) {
      setSelectedCampusFilterId(currentCampusId || 'all');
    }
  }, [lockedCampusId, canSwitchCampus, currentCampusId]);

  useEffect(() => {
    const preferredId = selectedAcademicYear?.id || activeAcademicYear?.id || '';
    if (preferredId) {
      setSelectedYearId(preferredId);
    }
  }, [selectedAcademicYear?.id, activeAcademicYear?.id]);

  const [allClasses, setAllClasses] = useState<any[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchEnrollmentFilter, setSearchEnrollmentFilter] = useState<SearchEnrollmentFilter>('all');
  const [excludedNotEnrolledCount, setExcludedNotEnrolledCount] = useState(0);
  const [isSearchingStudents, setIsSearchingStudents] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [isLoadingStudent, setIsLoadingStudent] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [scholarshipRegime, setScholarshipRegime] = useState<ScholarshipRegime>('standard');
  const [customAmount, setCustomAmount] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  // Target count preview for class / school bulk actions
  const [bulkTargetCount, setBulkTargetCount] = useState<number | null>(null);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);

  // Register & Report state
  const [registerLoading, setRegisterLoading] = useState(false);
  const [discountedStudents, setDiscountedStudents] = useState<any[]>([]);
  const [registerSearchTerm, setRegisterSearchTerm] = useState('');
  const [registerClassFilter, setRegisterClassFilter] = useState('all');
  const [registerPage, setRegisterPage] = useState(1);
  const [registerPerPage, setRegisterPerPage] = useState(25);
  const [reportPage, setReportPage] = useState(1);
  const [reportPerPage, setReportPerPage] = useState(25);

  const [resetModalStudent, setResetModalStudent] = useState<any | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);

  const registerReqRef = useRef(0);
  const studentReqRef = useRef(0);

  const effectiveCampusId = useMemo(
    () => resolveEffectiveCampusId(user, selectedCampusFilterId, campuses),
    [user, selectedCampusFilterId, campuses]
  );

  const allowUntaggedCampus = useMemo(
    () => shouldIncludeUntaggedCampusRows(effectiveCampusId, campuses),
    [effectiveCampusId, campuses]
  );

  const getCampusName = useCallback(
    (campusId?: string | null) => {
      if (!campusId) return 'Campus Principal';
      const found = campuses?.find(c => c.id === campusId);
      return found ? found.name : 'Campus Principal';
    },
    [campuses]
  );

  const activeCampusLabel = useMemo(() => {
    if (!effectiveCampusId) return hasMultipleCampuses ? 'Tous les Campus' : getCampusName(null);
    return getCampusName(effectiveCampusId);
  }, [effectiveCampusId, hasMultipleCampuses, getCampusName]);

  const activeYear = useMemo(() => {
    if (!allYears.length) return selectedAcademicYear || activeAcademicYear || null;
    if (selectedYearId) {
      const match = allYears.find(y => y.id === selectedYearId);
      if (match) return match;
    }
    const preferred = selectedAcademicYear || activeAcademicYear;
    return (
      (preferred && allYears.find(y => y.id === preferred.id)) ||
      allYears.find(y => y.is_active || y.status === 'ACTIVE') ||
      allYears[allYears.length - 1] ||
      null
    );
  }, [allYears, selectedYearId, selectedAcademicYear, activeAcademicYear]);

  const yearScope = useMemo(
    () => getAcademicYearScope(allYears, activeYear),
    [allYears, activeYear]
  );

  const isSelectedYearClosed = useMemo(() => {
    const status = String(activeYear?.status || '').toUpperCase();
    return Boolean(activeYear && !activeYear.is_active && ['PAST', 'CLOTUREE', 'ARCHIVED', 'CLOSED'].includes(status));
  }, [activeYear]);

  // Scoped classes for dropdowns (strictly matching active campus + legacy untagged policy)
  const classes = useMemo(() => {
    if (!effectiveCampusId) return allClasses;
    return allClasses.filter(
      c => c.campus_id === effectiveCampusId || (allowUntaggedCampus && !c.campus_id)
    );
  }, [allClasses, effectiveCampusId, allowUntaggedCampus]);

  const allClassesMap = useMemo(() => {
    const map = new Map<string, any>();
    allClasses.forEach(c => map.set(c.id, c));
    return map;
  }, [allClasses]);

  // Reset class filter if it no longer belongs to the newly selected campus
  useEffect(() => {
    if (registerClassFilter !== 'all' && !classes.some(c => c.id === registerClassFilter)) {
      setRegisterClassFilter('all');
    }
    if (selectedClassId && !classes.some(c => c.id === selectedClassId)) {
      setSelectedClassId('');
    }
  }, [classes, registerClassFilter, selectedClassId]);

  // Load academic years, school settings, and school classes
  useEffect(() => {
    let cancelled = false;
    const fetchInitial = async () => {
      if (!user?.school_id) return;
      const [{ data: years }, { data: schoolRow }, { data: cls }] = await Promise.all([
        supabase.from('academic_years').select('*').eq('school_id', user.school_id),
        supabase.from('schools').select('global_settings').eq('id', user.school_id).maybeSingle(),
        supabase.from('classes').select('*').eq('school_id', user.school_id).order('name'),
      ]);
      if (cancelled) return;

      const sortedYears = sortAcademicYearsChronologically(years || []);
      setAllYears(sortedYears);
      if (schoolRow?.global_settings) setSchoolSettings(schoolRow.global_settings);
      setAllClasses(cls || []);

      if (!selectedYearId && sortedYears.length > 0) {
        const preferred = selectedAcademicYear || activeAcademicYear;
        const resolved =
          (preferred && sortedYears.find(y => y.id === preferred.id)) ||
          sortedYears.find(y => y.is_active || y.status === 'ACTIVE') ||
          sortedYears[sortedYears.length - 1];
        if (resolved?.id) setSelectedYearId(resolved.id);
      }
    };
    fetchInitial();
    return () => {
      cancelled = true;
    };
  }, [user?.school_id]);

  // Bulletproof student search strictly scoped to active school & campus,
  // showing BOTH enrolled and non-enrolled students with clear status badges.
  // Uses direct `students` table fallback if the RPC errors, omits `campus_id`,
  // or returns empty (e.g. SQL `campus_id = NULL` mismatch or signature drift).
  useEffect(() => {
    let cancelled = false;
    const search = async () => {
      const trimmed = searchTerm.trim();
      if (trimmed.length < 2 || targetType !== 'student' || !user?.school_id) {
        setSearchResults([]);
        setExcludedNotEnrolledCount(0);
        setSearchError(null);
        setIsSearchingStudents(false);
        return;
      }

      setIsSearchingStudents(true);
      setSearchError(null);

      try {
        let rawCandidates: any[] = [];
        let rpcFailed = false;

        try {
          const rpcCampusParam = allowUntaggedCampus ? null : effectiveCampusId;
          const { data: rpcData, error: rpcErr } = await supabase.rpc('search_students_accent_insensitive', {
            p_school_id: user.school_id,
            p_query: trimmed,
            p_limit: 50,
            p_campus_id: rpcCampusParam,
          });
          if (rpcErr) {
            rpcFailed = true;
            console.warn('RPC recherche indisponible, bascule sur requête directe:', rpcErr.message);
          } else if (Array.isArray(rpcData) && rpcData.length > 0) {
            rawCandidates = rpcData;
          }
        } catch (rpcException) {
          rpcFailed = true;
          console.warn('Exception RPC recherche, bascule sur requête directe:', rpcException);
        }

        if (cancelled) return;

        // If RPC returned rows without campus_id, hydrate real columns from `students`
        if (rawCandidates.length > 0 && rawCandidates.some(s => s?.campus_id === undefined)) {
          const ids = rawCandidates.map(s => s.id).filter(Boolean);
          if (ids.length > 0) {
            const { data: hydratedRows } = await supabase
              .from('students')
              .select('id, campus_id, class_id, discount_amount, discount_label, is_foreign, status')
              .eq('school_id', user.school_id)
              .in('id', ids);
            if (cancelled) return;
            if (Array.isArray(hydratedRows) && hydratedRows.length > 0) {
              const hydMap = new Map(hydratedRows.map((h: any) => [h.id, h]));
              rawCandidates = rawCandidates.map(s => {
                const h = hydMap.get(s.id);
                return h ? { ...s, ...h } : s;
              });
            }
          }
        }

        // Direct accent-insensitive fallback whenever RPC fails OR returns 0 rows
        if (rpcFailed || rawCandidates.length === 0) {
          let stuQuery = supabase
            .from('students')
            .select('id, first_name, last_name, class_id, campus_id, discount_amount, discount_label, is_foreign, status')
            .eq('school_id', user.school_id)
            .order('last_name')
            .limit(1000);

          if (effectiveCampusId && !allowUntaggedCampus) {
            stuQuery = stuQuery.eq('campus_id', effectiveCampusId);
          } else if (effectiveCampusId && allowUntaggedCampus) {
            stuQuery = stuQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          }

          const { data: directRows, error: directErr } = await stuQuery;
          if (cancelled) return;
          if (directErr) {
            console.error('Erreur recherche directe élèves:', directErr);
            setSearchError('Impossible de charger la recherche élèves pour le moment.');
            setSearchResults([]);
            return;
          }

          const tokens = normalizeSearchText(trimmed).split(/\s+/).filter(Boolean);
          rawCandidates = (directRows || []).filter((s: any) => {
            const haystack = normalizeSearchText(
              `${s.first_name || ''} ${s.last_name || ''} ${s.last_name || ''} ${s.first_name || ''} ${String(s.id || '')}`
            );
            return tokens.every(tok => haystack.includes(tok));
          });
        }

        const campusFiltered = rawCandidates.filter((s: any) => {
          if (!effectiveCampusId) return true;
          return s.campus_id === effectiveCampusId || (allowUntaggedCampus && !s.campus_id);
        });

        if (campusFiltered.length === 0) {
          if (!cancelled) {
            setSearchResults([]);
            setExcludedNotEnrolledCount(0);
          }
          return;
        }

        const candidateIds = campusFiltered.slice(0, 80).map((s: any) => s.id).filter(Boolean);
        let enrRows: any[] = [];
        const { data: enrData, error: enrErr } = await supabase
          .from('enrollments')
          .select('student_id, academic_year_id, class_id, status, created_at')
          .eq('school_id', user.school_id)
          .in('student_id', candidateIds);

        if (enrErr) {
          // Graceful retry with minimal columns so enrollment status never blocks search display
          const { data: minEnrData } = await supabase
            .from('enrollments')
            .select('student_id, academic_year_id, class_id')
            .eq('school_id', user.school_id)
            .in('student_id', candidateIds);
          enrRows = minEnrData || [];
        } else {
          enrRows = enrData || [];
        }

        if (cancelled) return;

        // Deduplicate active enrollments by (student_id, academic_year_id)
        const byStudentYear = new Map<string, Map<string, any>>();
        enrRows.forEach((e: any) => {
          if (!e?.student_id || !e?.academic_year_id || isEnrollmentCancelled(e)) return;
          let yrMap = byStudentYear.get(e.student_id);
          if (!yrMap) {
            yrMap = new Map<string, any>();
            byStudentYear.set(e.student_id, yrMap);
          }
          const prev = yrMap.get(e.academic_year_id);
          if (!prev || new Date(e.created_at || 0).getTime() >= new Date(prev.created_at || 0).getTime()) {
            yrMap.set(e.academic_year_id, e);
          }
        });

        const enriched = campusFiltered.slice(0, 80).map((s: any) => {
          const yrMap = byStudentYear.get(s.id) || new Map<string, any>();
          const activeEnr = activeYear?.id ? yrMap.get(activeYear.id) || null : null;
          const hasPriorEnr = activeYear
            ? Array.from(yrMap.keys()).some(yrId => {
                if (yrId === activeYear.id) return false;
                const yrObj = allYears.find(y => y.id === yrId);
                return Boolean(yrObj && isAcademicYearBefore(yrObj, activeYear));
              })
            : false;

          const isEnrolled = yearScope.isInitialOrSoleYear ? true : Boolean(activeEnr);
          const enrollmentStatus: 'reenrolled' | 'enrolled' | 'not_enrolled' = activeEnr
            ? hasPriorEnr
              ? 'reenrolled'
              : 'enrolled'
            : yearScope.isInitialOrSoleYear
              ? 'enrolled'
              : 'not_enrolled';

          const sessionClassId = activeEnr?.class_id || null;
          const baseClassId = s.class_id || null;
          const resolvedClassId = sessionClassId || (yearScope.isInitialOrSoleYear ? baseClassId : null);
          const resolvedClass = resolvedClassId
            ? allClassesMap.get(resolvedClassId) || (s.class_name && !sessionClassId ? { name: s.class_name } : null)
            : null;
          const fallbackBaseClass = baseClassId
            ? allClassesMap.get(baseClassId) || (s.class_name ? { name: s.class_name } : null)
            : s.class_name
              ? { name: s.class_name }
              : null;

          return {
            ...s,
            class_id: resolvedClassId,
            class: resolvedClass,
            baseClass: fallbackBaseClass,
            isEnrolledInActiveYear: isEnrolled,
            hasExplicitEnrollmentInActiveYear: Boolean(activeEnr),
            enrollmentStatus,
          };
        });

        const eligibleStudents = enriched.filter((s: any) => s.isEnrolledInActiveYear);
        const notEnrolledExcluded = Math.max(0, enriched.length - eligibleStudents.length);

        // Sort Réinscrits then Inscrits
        eligibleStudents.sort((a: any, b: any) => {
          const rank = (x: any) => (x.enrollmentStatus === 'reenrolled' ? 0 : 1);
          return rank(a) - rank(b);
        });

        if (!cancelled) {
          setExcludedNotEnrolledCount(notEnrolledExcluded);
          setSearchResults(eligibleStudents);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Erreur inattendue recherche d'élèves:", err);
          setSearchError('Impossible de charger la recherche élèves pour le moment.');
          setSearchResults([]);
          setExcludedNotEnrolledCount(0);
        }
      } finally {
        if (!cancelled) setIsSearchingStudents(false);
      }
    };
    const timer = setTimeout(search, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    searchTerm,
    targetType,
    user?.school_id,
    effectiveCampusId,
    allowUntaggedCampus,
    allClassesMap,
    allYears,
    activeYear,
    yearScope.isInitialOrSoleYear,
  ]);

  // Live student count preview for bulk scopes (class / school)
  useEffect(() => {
    let cancelled = false;
    const loadBulkPreview = async () => {
      if (activeTab !== 'form' || targetType === 'student' || !user?.school_id || !activeYear?.id) {
        setBulkTargetCount(null);
        return;
      }
      if (targetType === 'class' && !selectedClassId) {
        setBulkTargetCount(null);
        return;
      }

      setBulkPreviewLoading(true);
      try {
        const isSpecificClass = targetType === 'class' && selectedClassId && selectedClassId !== 'all';
        if (!yearScope.isInitialOrSoleYear) {
          let enrQuery = supabase
            .from('enrollments')
            .select('student_id')
            .eq('school_id', user.school_id)
            .eq('academic_year_id', activeYear.id);
          if (isSpecificClass) enrQuery = enrQuery.eq('class_id', selectedClassId);
          const { data: enrs } = await enrQuery;
          const ids = Array.from(new Set((enrs || []).map((e: any) => e.student_id).filter(Boolean)));
          if (ids.length === 0) {
            if (!cancelled) setBulkTargetCount(0);
            return;
          }
          let stuQuery = supabase
            .from('students')
            .select('id, campus_id')
            .eq('school_id', user.school_id)
            .in('id', ids);
          if (effectiveCampusId && !allowUntaggedCampus) {
            stuQuery = stuQuery.eq('campus_id', effectiveCampusId);
          } else if (effectiveCampusId && allowUntaggedCampus) {
            stuQuery = stuQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          }
          const { data: stuData } = await stuQuery;
          if (!cancelled) setBulkTargetCount((stuData || []).length);
        } else {
          let stuQuery = supabase
            .from('students')
            .select('id, campus_id')
            .eq('school_id', user.school_id);
          if (isSpecificClass) stuQuery = stuQuery.eq('class_id', selectedClassId);
          if (effectiveCampusId && !allowUntaggedCampus) {
            stuQuery = stuQuery.eq('campus_id', effectiveCampusId);
          } else if (effectiveCampusId && allowUntaggedCampus) {
            stuQuery = stuQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          }
          const { data: stuData } = await stuQuery;
          if (!cancelled) setBulkTargetCount((stuData || []).length);
        }
      } catch {
        if (!cancelled) setBulkTargetCount(null);
      } finally {
        if (!cancelled) setBulkPreviewLoading(false);
      }
    };
    loadBulkPreview();
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    targetType,
    selectedClassId,
    user?.school_id,
    activeYear?.id,
    yearScope.isInitialOrSoleYear,
    effectiveCampusId,
    allowUntaggedCampus,
  ]);

  // Load pricing & financial history strictly scoped to school + selected academic year
  const loadStudentPricing = useCallback(
    async (student: any) => {
      if (!activeYear?.id || !user?.school_id || !student?.id) return;
      const reqId = ++studentReqRef.current;
      setIsLoadingStudent(true);

      try {
        const [{ data: rateRes }, { data: enrollData }, { data: allStuEnrolls }, { data: payments }, { data: adHocData }] =
          await Promise.all([
            supabase
              .from('exchange_rates')
              .select('*')
              .eq('school_id', user.school_id)
              .order('effective_date', { ascending: false })
              .limit(1),
            supabase
              .from('enrollments')
              .select('id, class_id, tuition_discount, tuition_addition, status, created_at')
              .eq('school_id', user.school_id)
              .eq('student_id', student.id)
              .eq('academic_year_id', activeYear.id)
              .order('created_at', { ascending: false }),
            supabase
              .from('enrollments')
              .select('academic_year_id, status')
              .eq('school_id', user.school_id)
              .eq('student_id', student.id),
            supabase
              .from('payments')
              .select('amount, currency, amount_htg_equivalent, payment_method, status')
              .eq('school_id', user.school_id)
              .eq('student_id', student.id)
              .eq('academic_year_id', activeYear.id),
            supabase
              .from('student_ad_hoc_fees')
              .select(`
                custom_amount,
                campaign:ad_hoc_campaigns!campaign_id(id, amount, currency, academic_year_id)
              `)
              .eq('school_id', user.school_id)
              .eq('student_id', student.id),
          ]);

        if (reqId !== studentReqRef.current) return;

        const exchangeRate = Number(rateRes?.[0]?.rate_usd_to_htg || rateRes?.[0]?.rate || 135);
        const currentEnrollment = (enrollData || []).find((e: any) => !isEnrollmentCancelled(e)) || null;
        // On non-initial sessions, NEVER fall back to student.class_id if not enrolled in the target session.
        const effectiveClassId = yearScope.isInitialOrSoleYear
          ? currentEnrollment?.class_id || student.class_id || null
          : currentEnrollment?.class_id || null;
        const resolvedClass = effectiveClassId
          ? allClassesMap.get(effectiveClassId) || (yearScope.isInitialOrSoleYear ? student.class : null)
          : null;

        let plan: any = null;
        if (effectiveClassId) {
          const { data: planData } = await supabase
            .from('fee_plans')
            .select('*')
            .eq('school_id', user.school_id)
            .eq('class_id', effectiveClassId)
            .eq('academic_year_id', activeYear.id)
            .maybeSingle();
          if (reqId !== studentReqRef.current) return;
          plan = planData;
        }

        // Strict chronological check: only earlier non-cancelled academic years qualify as prior enrollment
        const hasPreviousEnrollment = (allStuEnrolls || []).some((e: any) => {
          if (!e?.academic_year_id || e.academic_year_id === activeYear.id || isEnrollmentCancelled(e)) return false;
          const yrObj = allYears.find(y => y.id === e.academic_year_id);
          return Boolean(yrObj && isAcademicYearBefore(yrObj, activeYear));
        });

        let adHocFeesTotal = 0;
        (adHocData || []).forEach((fee: any) => {
          const camp = Array.isArray(fee.campaign) ? fee.campaign[0] : fee.campaign;
          if (camp && camp.academic_year_id === activeYear.id) {
            const amt =
              fee.custom_amount !== null && fee.custom_amount !== undefined
                ? Number(fee.custom_amount)
                : Number(camp.amount || 0);
            adHocFeesTotal += camp.currency === 'USD' ? amt * exchangeRate : amt;
          }
        });

        let admHTG = 0;
        let admUSD = 0;
        let tuiHTG = 0;
        let tuiUSD = 0;
        let miscHTG = 0;
        let miscUSD = 0;
        let admissionTotal = 0;
        let tuitionTotal = 0;
        let miscTotal = 0;

        if (plan) {
          admHTG = hasPreviousEnrollment ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0);
          admUSD = hasPreviousEnrollment ? Number(plan.reenrollment_fee_usd || 0) : Number(plan.inscription_fee_usd || 0);
          admissionTotal = admHTG + admUSD * exchangeRate;

          tuiHTG = Number(plan.tuition_fee || 0);
          tuiUSD = Number(plan.tuition_fee_usd || 0);
          const baseTuition = tuiHTG + tuiUSD * exchangeRate;
          const applicableTuition =
            student.is_foreign && plan.foreign_tuition_fee
              ? Number(plan.foreign_tuition_fee)
              : baseTuition;
          tuitionTotal = applicableTuition + Number(currentEnrollment?.tuition_addition || 0);

          if (plan.is_misc_mandatory) {
            miscHTG = Number(plan.misc_fee_htg || 0);
            miscUSD = Number(plan.misc_fee_usd || 0);
            miscTotal = miscHTG + miscUSD * exchangeRate;
          }
        }

        const initialTotal = admissionTotal + tuitionTotal + miscTotal + adHocFeesTotal;

        const paidAmount = (payments || [])
          .filter(isPaymentCompleted)
          .reduce((acc, p) => {
            const htgEq = Number(p.amount_htg_equivalent);
            if (htgEq > 0 && !Number.isNaN(htgEq)) return acc + htgEq;
            return acc + (p.currency === 'USD' ? Number(p.amount || 0) * exchangeRate : Number(p.amount || 0));
          }, 0);

        const resolvedDiscount = getStudentYearDiscount({
          student,
          enrollment: currentEnrollment ? { ...currentEnrollment, academic_year_id: activeYear.id } : null,
          yearScope,
          targetYearId: activeYear.id,
          schoolGlobalSettings: schoolSettings || (school as any)?.global_settings,
        });

        const existingDiscountAmount = resolvedDiscount.amount;
        const existingDiscountLabel = resolvedDiscount.label;
        const hasExistingDiscount = existingDiscountAmount > 0;
        const netContractTotal = Math.max(0, initialTotal - existingDiscountAmount);
        const detteRestanteReelle = Math.max(0, netContractTotal - paidAmount);

        setSelectedStudent({
          ...student,
          class: resolvedClass || student.class,
          class_id: effectiveClassId,
          discount_amount: existingDiscountAmount,
          discount_label: existingDiscountLabel,
          currentEnrollment,
          effectiveClassId,
          isEnrolledInActiveYear: Boolean(currentEnrollment),
          hasPreviousEnrollment,
          admHTG,
          admUSD,
          tuiHTG,
          tuiUSD,
          miscHTG,
          miscUSD,
          admissionTotal,
          tuitionTotal,
          miscTotal,
          adHocFeesTotal,
          initialTotal,
          existingDiscountAmount,
          existingDiscountLabel,
          hasExistingDiscount,
          netContractTotal,
          detteRestanteReelle,
          paidAmount,
          exchangeRate,
        });
      } catch (err) {
        console.error('Erreur chargement tarification élève:', err);
        toast.error("Impossible de charger la situation financière de l'élève.");
      } finally {
        if (reqId === studentReqRef.current) setIsLoadingStudent(false);
      }
    },
    [activeYear, allYears, allClassesMap, user.school_id, yearScope, schoolSettings, school]
  );

  // Re-evaluate loaded student when academic year changes
  useEffect(() => {
    if (selectedStudent?.id && activeYear?.id && targetType === 'student') {
      loadStudentPricing(selectedStudent);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeYear?.id]);

  // Load register data strictly isolated by school, campus (incl. untagged rule), and academic year
  const fetchRegisterData = useCallback(async () => {
    if (!user?.school_id) return;
    const reqId = ++registerReqRef.current;
    setRegisterLoading(true);
    try {
      const [{ data: yearsData }, { data: schoolRow }, { data: clsRows }] = await Promise.all([
        supabase.from('academic_years').select('*').eq('school_id', user.school_id),
        supabase.from('schools').select('global_settings').eq('id', user.school_id).maybeSingle(),
        supabase.from('classes').select('id, name, level, campus_id').eq('school_id', user.school_id),
      ]);
      if (reqId !== registerReqRef.current) return;

      const sortedYears = sortAcademicYearsChronologically(yearsData || []);
      const targetYear =
        (selectedYearId && sortedYears.find(y => y.id === selectedYearId)) ||
        (activeYear?.id && sortedYears.find(y => y.id === activeYear.id)) ||
        sortedYears.find(y => y.is_active || y.status === 'ACTIVE') ||
        sortedYears[sortedYears.length - 1] ||
        null;
      const targetScope = getAcademicYearScope(sortedYears, targetYear);
      const latestSettings = schoolRow?.global_settings || schoolSettings || (school as any)?.global_settings;
      if (schoolRow?.global_settings) setSchoolSettings(schoolRow.global_settings);
      if (clsRows) setAllClasses(clsRows);

      const clsMap = new Map<string, any>();
      (clsRows || []).forEach((c: any) => clsMap.set(c.id, c));

      if (targetScope.isInitialOrSoleYear || !targetYear) {
        let query = supabase
          .from('students')
          .select(`
            id,
            first_name,
            last_name,
            discount_amount,
            discount_label,
            campus_id,
            class_id,
            created_at,
            class:classes (id, name, level)
          `)
          .eq('school_id', user.school_id);

        if (effectiveCampusId && !allowUntaggedCampus) {
          query = query.eq('campus_id', effectiveCampusId);
        } else if (effectiveCampusId && allowUntaggedCampus) {
          query = query.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
        }

        const [{ data: stuRows, error }, { data: enrRows }] = await Promise.all([
          query.order('last_name'),
          targetYear
            ? supabase
                .from('enrollments')
                .select('student_id, academic_year_id, class_id, tuition_discount')
                .eq('school_id', user.school_id)
                .eq('academic_year_id', targetYear.id)
            : Promise.resolve({ data: [] } as any),
        ]);
        if (reqId !== registerReqRef.current) return;
        if (error) throw error;

        const enrMap = new Map<string, any>();
        (enrRows || []).forEach((e: any) => enrMap.set(e.student_id, e));

        const rows = (stuRows || [])
          .map((st: any) => {
            const enr = enrMap.get(st.id) || null;
            const resolved = getStudentYearDiscount({
              student: st,
              enrollment: enr,
              yearScope: targetScope,
              targetYearId: targetYear?.id || null,
              schoolGlobalSettings: latestSettings,
            });
            const resolvedClassId = enr?.class_id || st.class_id;
            const resolvedClass = (resolvedClassId && clsMap.get(resolvedClassId)) || st.class || null;
            return {
              ...st,
              class_id: resolvedClassId,
              class: resolvedClass,
              discount_amount: resolved.amount,
              discount_label: resolved.label,
              discount_regime: resolved.regime || 'standard',
            };
          })
          .filter((st: any) => Number(st.discount_amount || 0) > 0);
        setDiscountedStudents(rows);
      } else {
        const { data: enrRows, error: enrErr } = await supabase
          .from('enrollments')
          .select('id, student_id, academic_year_id, class_id, tuition_discount')
          .eq('school_id', user.school_id)
          .eq('academic_year_id', targetYear.id)
          .gt('tuition_discount', 0);
        if (reqId !== registerReqRef.current) return;
        if (enrErr) throw enrErr;

        const studentIds = Array.from(new Set((enrRows || []).map((e: any) => e.student_id).filter(Boolean)));
        if (studentIds.length === 0) {
          setDiscountedStudents([]);
          return;
        }

        let stuQuery = supabase
          .from('students')
          .select(`
            id,
            first_name,
            last_name,
            discount_amount,
            discount_label,
            campus_id,
            class_id,
            created_at,
            class:classes (id, name, level)
          `)
          .eq('school_id', user.school_id)
          .in('id', studentIds);

        if (effectiveCampusId && !allowUntaggedCampus) {
          stuQuery = stuQuery.eq('campus_id', effectiveCampusId);
        } else if (effectiveCampusId && allowUntaggedCampus) {
          stuQuery = stuQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
        }

        const { data: stuRows, error: stuErr } = await stuQuery.order('last_name');
        if (reqId !== registerReqRef.current) return;
        if (stuErr) throw stuErr;

        const enrMap = new Map<string, any>();
        (enrRows || []).forEach((e: any) => enrMap.set(e.student_id, e));

        const rows = (stuRows || [])
          .map((st: any) => {
            const enr = enrMap.get(st.id) || null;
            const resolved = getStudentYearDiscount({
              student: st,
              enrollment: enr,
              yearScope: targetScope,
              targetYearId: targetYear.id,
              schoolGlobalSettings: latestSettings,
            });
            const resolvedClassId = enr?.class_id || st.class_id;
            const resolvedClass = (resolvedClassId && clsMap.get(resolvedClassId)) || st.class || null;
            return {
              ...st,
              class_id: resolvedClassId,
              class: resolvedClass,
              discount_amount: resolved.amount,
              discount_label: resolved.label,
              discount_regime: resolved.regime || 'standard',
            };
          })
          .filter((st: any) => Number(st.discount_amount || 0) > 0);
        setDiscountedStudents(rows);
      }
    } catch (err) {
      if (reqId !== registerReqRef.current) return;
      console.error('Erreur chargement registre réévaluations:', err);
      toast.error('Impossible de charger le registre des réévaluations.');
    } finally {
      if (reqId === registerReqRef.current) setRegisterLoading(false);
    }
  }, [
    user?.school_id,
    selectedYearId,
    activeYear?.id,
    effectiveCampusId,
    allowUntaggedCampus,
    schoolSettings,
    school,
  ]);

  // Always load register on mount & whenever tenant/campus/session changes (keeps header badges accurate)
  useEffect(() => {
    fetchRegisterData();
  }, [fetchRegisterData]);

  // Reset pagination when filters change
  useEffect(() => {
    setRegisterPage(1);
    setReportPage(1);
  }, [registerSearchTerm, registerClassFilter, effectiveCampusId, selectedYearId]);

  const currentCategories = useMemo(() => getDiscountCategories(scholarshipRegime), [scholarshipRegime]);

  const { discountValue, originalDiscountValue, isCapped, eligibleBaseAmount } = useMemo(() => {
    const cat = currentCategories.find(c => c.id === selectedCategory);
    if (!cat) return { discountValue: 0, originalDiscountValue: 0, isCapped: false, eligibleBaseAmount: 0 };

    if (targetType === 'student') {
      if (!selectedStudent) return { discountValue: 0, originalDiscountValue: 0, isCapped: false, eligibleBaseAmount: 0 };

      const tuitionBase = Number(selectedStudent.tuitionTotal || 0);
      const miscBase = Number(selectedStudent.miscTotal || 0);
      const baseEligible = scholarshipRegime === 'complete' ? tuitionBase + miscBase : tuitionBase;

      const rawDiscount =
        cat.id === 'reset'
          ? 0
          : cat.id === 'custom'
            ? Math.max(0, parseFloat(customAmount) || 0)
            : (baseEligible * cat.value) / 100;

      const cappedDiscount = Math.min(rawDiscount, baseEligible);
      return {
        discountValue: cappedDiscount,
        originalDiscountValue: rawDiscount,
        isCapped: rawDiscount > baseEligible,
        eligibleBaseAmount: baseEligible,
      };
    }

    return {
      discountValue: cat.value,
      originalDiscountValue: cat.value,
      isCapped: false,
      eligibleBaseAmount: 0,
    };
  }, [selectedCategory, scholarshipRegime, customAmount, selectedStudent, targetType, currentCategories]);

  // IMPORTANT: Always compute finalTotal from initialTotal (gross contract),
  // because applying a new discount replaces the previous one rather than stacking on netContractTotal.
  const finalTotal =
    targetType === 'student' && selectedStudent
      ? Math.max(0, Number(selectedStudent.initialTotal || 0) - discountValue)
      : 0;

  const newRemainingDebt =
    targetType === 'student' && selectedStudent
      ? Math.max(0, finalTotal - Number(selectedStudent.paidAmount || 0))
      : 0;

  const discountSummaryLabel = useMemo(() => {
    if (!selectedCategory || selectedCategory === 'reset') return 'Tarif plein rétabli';
    if (discountValue === 0) return 'Aucune déduction';
    const cat = currentCategories.find(c => c.id === selectedCategory);
    if (cat?.id === 'custom') return `Forfaitaire (${scholarshipRegime === 'complete' ? 'Global' : 'Scolarité'})`;
    if (cat?.id === 'sibling') return 'Réduction fratrie';
    if (cat?.id === 'staff') return 'Avantage collaborateur';
    if (cat?.id === 'excellence') return scholarshipRegime === 'complete' ? "Bourse d'excellence intégrale" : "Bourse d'excellence";
    if (cat?.id === 'social' || cat?.id === 'social_partial') return 'Appui social';
    return cat?.label || 'Ajustement';
  }, [selectedCategory, discountValue, scholarshipRegime, currentCategories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (isSelectedYearClosed) {
      toast.error(`La session ${activeYear?.label || ''} est clôturée (lecture seule).`);
      return;
    }

    const parsedAmount = customAmount ? parseFloat(customAmount) : undefined;
    const validationResult = discountSchema.safeParse({
      category: selectedCategory,
      scholarshipRegime,
      customAmount: parsedAmount,
      targetType,
    });

    if (!validationResult.success) {
      toast.error(validationResult.error.issues[0].message);
      return;
    }

    if (parsedAmount !== undefined && parsedAmount < 0) {
      toast.error('Le montant ne peut pas être négatif');
      return;
    }

    const cat = currentCategories.find(c => c.id === selectedCategory);
    if (!cat) return;

    if (targetType === 'student') {
      if (!selectedStudent) return;
      if (selectedStudent.hasExistingDiscount) {
        setIsConfirmModalOpen(true);
        return;
      }
      executeSubmit();
    } else {
      setIsConfirmModalOpen(true);
    }
  };

  const executeSubmit = async () => {
    const cat = currentCategories.find(c => c.id === selectedCategory);
    if (!cat) return;

    setIsSubmitting(true);
    try {
      let updatedCount = 0;
      let skippedCount = 0;

      if (targetType === 'student') {
        if (!selectedStudent) return;

        const computedLabel = cat.id !== 'reset' ? cat.label : null;

        if (yearScope.isInitialOrSoleYear || !activeYear?.id) {
          const { error } = await supabase
            .from('students')
            .update({ discount_amount: discountValue, discount_label: computedLabel })
            .eq('id', selectedStudent.id)
            .eq('school_id', user.school_id);
          if (error) throw error;

          if (activeYear?.id) {
            await supabase
              .from('enrollments')
              .update({ tuition_discount: 0 })
              .eq('school_id', user.school_id)
              .eq('student_id', selectedStudent.id)
              .eq('academic_year_id', activeYear.id);
          }
        } else {
          const { data: existingEnr } = await supabase
            .from('enrollments')
            .select('id')
            .eq('school_id', user.school_id)
            .eq('student_id', selectedStudent.id)
            .eq('academic_year_id', activeYear.id)
            .maybeSingle();

          if (!existingEnr) {
            throw new Error(
              `Cet(te) ${terminology.student.toLowerCase()} n'est pas inscrit(e) pour ${activeYear.label || 'cette session'}.`
            );
          }

          const { error: enrErr } = await supabase
            .from('enrollments')
            .update({ tuition_discount: discountValue })
            .eq('id', existingEnr.id)
            .eq('school_id', user.school_id);
          if (enrErr) throw enrErr;
        }

        if (activeYear?.id) {
          await saveYearDiscountMetadata(supabase, {
            schoolId: user.school_id,
            yearId: activeYear.id,
            entries: [
              {
                studentId: selectedStudent.id,
                amount: discountValue,
                label: computedLabel,
                regime: scholarshipRegime,
              },
            ],
          });
        }
        emitFinanceDataUpdated(user.school_id);

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'UPDATE',
          entity_type: 'student',
          entity_id: selectedStudent.id,
          details: {
            type: 'discount_applied',
            amount: discountValue,
            label: computedLabel,
            regime: scholarshipRegime,
            campus_id: selectedStudent.campus_id || effectiveCampusId || null,
            academic_year_id: activeYear?.id || null,
            academic_year_label: activeYear?.label || null,
            student_name: formatStudentName(selectedStudent.last_name, selectedStudent.first_name).fullName,
          },
        });
      } else {
        const isSpecificClass = targetType === 'class' && selectedClassId && selectedClassId.toLowerCase() !== 'all';

        let studentsToUpdate: any[] = [];
        let activeEnrollments: any[] = [];

        if (!yearScope.isInitialOrSoleYear && activeYear?.id) {
          let enrQuery = supabase
            .from('enrollments')
            .select('id, student_id, class_id, tuition_discount, tuition_addition')
            .eq('school_id', user.school_id)
            .eq('academic_year_id', activeYear.id);
          if (isSpecificClass) enrQuery = enrQuery.eq('class_id', selectedClassId);
          const { data: yrEnrs } = await enrQuery;
          activeEnrollments = yrEnrs || [];
          const enrolledIds = Array.from(new Set(activeEnrollments.map(e => e.student_id).filter(Boolean)));
          if (enrolledIds.length === 0) {
            throw new Error(`Aucun(e) ${terminology.student.toLowerCase()} inscrit(e) pour cette session.`);
          }
          let stuQuery = supabase
            .from('students')
            .select('*')
            .eq('school_id', user.school_id)
            .in('id', enrolledIds);
          if (effectiveCampusId && !allowUntaggedCampus) {
            stuQuery = stuQuery.eq('campus_id', effectiveCampusId);
          } else if (effectiveCampusId && allowUntaggedCampus) {
            stuQuery = stuQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          }
          const { data: stuData } = await stuQuery;
          studentsToUpdate = stuData || [];
        } else {
          let query = supabase.from('students').select('*').eq('school_id', user.school_id);
          if (isSpecificClass) query = query.eq('class_id', selectedClassId);
          if (effectiveCampusId && !allowUntaggedCampus) {
            query = query.eq('campus_id', effectiveCampusId);
          } else if (effectiveCampusId && allowUntaggedCampus) {
            query = query.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          }
          const { data: stuData } = await query;
          studentsToUpdate = stuData || [];
          if (studentsToUpdate.length > 0 && activeYear?.id) {
            const { data: enrs } = await supabase
              .from('enrollments')
              .select('id, student_id, class_id, tuition_discount, tuition_addition')
              .eq('school_id', user.school_id)
              .eq('academic_year_id', activeYear.id)
              .in('student_id', studentsToUpdate.map(s => s.id));
            activeEnrollments = enrs || [];
          }
        }

        if (!studentsToUpdate.length) {
          throw new Error(`Aucun(e) ${terminology.student.toLowerCase()} trouvé(e) dans ce périmètre.`);
        }

        const { data: rateRes } = await supabase
          .from('exchange_rates')
          .select('*')
          .eq('school_id', user.school_id)
          .order('effective_date', { ascending: false })
          .limit(1);

        const exchangeRate = Number(rateRes?.[0]?.rate_usd_to_htg || rateRes?.[0]?.rate || 135);
        const activeEnrollMap = new Map(activeEnrollments.map(e => [e.student_id, e]));

        const classIds = Array.from(
          new Set(
            studentsToUpdate
              .map(s => activeEnrollMap.get(s.id)?.class_id || s.class_id)
              .filter(Boolean)
          )
        );
        const { data: plans } =
          classIds.length > 0 && activeYear?.id
            ? await supabase
                .from('fee_plans')
                .select('*')
                .eq('school_id', user.school_id)
                .in('class_id', classIds)
                .eq('academic_year_id', activeYear.id)
            : { data: [] };

        const planMap = new Map((plans || []).map((p: any) => [p.class_id, p]));
        const metadataEntries: Array<{ studentId: string; amount: number; label: string | null; regime: 'standard' | 'complete' }> = [];

        for (const student of studentsToUpdate) {
          const activeEnroll = activeEnrollMap.get(student.id);
          if (!yearScope.isInitialOrSoleYear && !activeEnroll) {
            skippedCount++;
            continue;
          }
          const effectiveClassId = activeEnroll?.class_id || student.class_id;
          const plan = planMap.get(effectiveClassId);

          let tuitionTotal = 0;
          let miscTotal = 0;

          if (plan) {
            const baseTuition = Number(plan.tuition_fee || 0) + Number(plan.tuition_fee_usd || 0) * exchangeRate;
            const applicableTuition =
              student.is_foreign && plan.foreign_tuition_fee
                ? Number(plan.foreign_tuition_fee)
                : baseTuition;
            tuitionTotal = applicableTuition + Number(activeEnroll?.tuition_addition || 0);

            if (plan.is_misc_mandatory) {
              miscTotal = Number(plan.misc_fee_htg || 0) + Number(plan.misc_fee_usd || 0) * exchangeRate;
            }
          }

          const baseEligible = scholarshipRegime === 'complete' ? tuitionTotal + miscTotal : tuitionTotal;
          let calculatedDiscount =
            cat.id === 'reset'
              ? 0
              : cat.id === 'custom'
                ? Math.max(0, parseFloat(customAmount) || 0)
                : (baseEligible * cat.value) / 100;
          calculatedDiscount = Math.min(calculatedDiscount, baseEligible);

          const currentYearDiscount = getStudentYearDiscount({
            student,
            enrollment: activeEnroll || null,
            yearScope,
            targetYearId: activeYear?.id || null,
            schoolGlobalSettings: schoolSettings || (school as any)?.global_settings,
          }).amount;

          if (cat.id !== 'reset' && currentYearDiscount >= calculatedDiscount) {
            skippedCount++;
            continue;
          }

          const finalLabel = cat.id !== 'reset' ? cat.label : null;

          if (yearScope.isInitialOrSoleYear) {
            await supabase
              .from('students')
              .update({ discount_amount: calculatedDiscount, discount_label: finalLabel })
              .eq('id', student.id)
              .eq('school_id', user.school_id);
            if (activeEnroll?.id) {
              await supabase
                .from('enrollments')
                .update({ tuition_discount: 0 })
                .eq('id', activeEnroll.id)
                .eq('school_id', user.school_id);
            }
          } else if (activeEnroll?.id) {
            await supabase
              .from('enrollments')
              .update({ tuition_discount: calculatedDiscount })
              .eq('id', activeEnroll.id)
              .eq('school_id', user.school_id);
          }

          metadataEntries.push({
            studentId: student.id,
            amount: calculatedDiscount,
            label: finalLabel,
            regime: scholarshipRegime,
          });
          updatedCount++;
        }

        if (activeYear?.id && metadataEntries.length > 0) {
          await saveYearDiscountMetadata(supabase, {
            schoolId: user.school_id,
            yearId: activeYear.id,
            entries: metadataEntries,
          });
        }
        emitFinanceDataUpdated(user.school_id);

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'UPDATE',
          entity_type: 'student',
          details: {
            type: 'bulk_discount_applied',
            target: targetType,
            campus_id: effectiveCampusId || null,
            academic_year_id: activeYear?.id || null,
            academic_year_label: activeYear?.label || null,
            class_id: targetType === 'class' ? selectedClassId : null,
            label: cat.label,
            regime: scholarshipRegime,
            count: updatedCount,
            skipped: skippedCount,
          },
        });
      }

      setShowSuccess(true);
      toast.success(
        targetType === 'student'
          ? 'Réévaluation enregistrée.'
          : `${updatedCount} mis à jour, ${skippedCount} ignoré(s).`
      );
      fetchRegisterData();
    } catch (err: any) {
      toast.error(err.message || 'Erreur lors de la réévaluation.');
    } finally {
      setIsSubmitting(false);
      setIsConfirmModalOpen(false);
    }
  };

  const handleCancelStudentDiscount = async () => {
    if (!resetModalStudent || !user?.school_id) return;
    if (isSelectedYearClosed) {
      toast.error(`La session ${activeYear?.label || ''} est clôturée (lecture seule).`);
      setResetModalStudent(null);
      return;
    }
    setIsSubmitting(true);
    try {
      if (yearScope.isInitialOrSoleYear || !activeYear?.id) {
        const { error } = await supabase
          .from('students')
          .update({ discount_amount: 0, discount_label: null })
          .eq('id', resetModalStudent.id)
          .eq('school_id', user.school_id);
        if (error) throw error;
      }

      if (activeYear?.id) {
        const { error: enrErr } = await supabase
          .from('enrollments')
          .update({ tuition_discount: 0 })
          .eq('school_id', user.school_id)
          .eq('student_id', resetModalStudent.id)
          .eq('academic_year_id', activeYear.id);
        if (enrErr) throw enrErr;

        await saveYearDiscountMetadata(supabase, {
          schoolId: user.school_id,
          yearId: activeYear.id,
          entries: [{ studentId: resetModalStudent.id, amount: 0, label: null }],
        });
      }
      emitFinanceDataUpdated(user.school_id);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'student',
        entity_id: resetModalStudent.id,
        details: {
          type: 'discount_reset',
          campus_id: resetModalStudent.campus_id || effectiveCampusId || null,
          academic_year_id: activeYear?.id || null,
          academic_year_label: activeYear?.label || null,
          student_name: formatStudentName(resetModalStudent.last_name, resetModalStudent.first_name).fullName,
        },
      });

      const cancelledId = resetModalStudent.id;
      toast.success(`Remise annulée pour ${resetModalStudent.first_name} ${resetModalStudent.last_name}.`);
      setResetModalStudent(null);
      if (selectedStudent?.id === cancelledId) {
        loadStudentPricing(selectedStudent);
      }
      fetchRegisterData();
    } catch {
      toast.error("Erreur lors de l'annulation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setSelectedStudent(null);
    setSearchTerm('');
    setSearchResults([]);
    setExcludedNotEnrolledCount(0);
    setSearchError(null);
    setSelectedCategory('');
    setCustomAmount('');
    setShowSuccess(false);
    setSelectedClassId('');
  };

  const searchEnrollmentCounts = useMemo(() => {
    const reenrolled = searchResults.filter(s => s.enrollmentStatus === 'reenrolled').length;
    const enrolled = searchResults.length - reenrolled;
    return { all: searchResults.length, enrolled, reenrolled };
  }, [searchResults]);

  const displayedSearchResults = useMemo(() => {
    const filtered = searchResults.filter(s => {
      if (searchEnrollmentFilter === 'enrolled') return s.enrollmentStatus === 'enrolled';
      if (searchEnrollmentFilter === 'reenrolled') return s.enrollmentStatus === 'reenrolled';
      return true;
    });
    return filtered.slice(0, 10);
  }, [searchResults, searchEnrollmentFilter]);

  // Filtered register rows (strictly matching campus + search + class)
  const filteredRegisterStudents = useMemo(() => {
    const q = registerSearchTerm.trim().toLowerCase();
    return discountedStudents.filter(st => {
      const fullName = `${st.first_name || ''} ${st.last_name || ''} ${st.last_name || ''} ${st.first_name || ''}`.toLowerCase();
      const nameMatch =
        !q ||
        fullName.includes(q) ||
        (st.id || '').toLowerCase().includes(q) ||
        (st.discount_label || '').toLowerCase().includes(q);
      const classMatch = registerClassFilter === 'all' || st.class_id === registerClassFilter;
      const campusMatch = !effectiveCampusId
        ? true
        : st.campus_id === effectiveCampusId || (allowUntaggedCampus && !st.campus_id);
      return nameMatch && classMatch && campusMatch;
    });
  }, [discountedStudents, registerSearchTerm, registerClassFilter, effectiveCampusId, allowUntaggedCampus]);

  const totalRegisterDiscountHTG = useMemo(
    () => filteredRegisterStudents.reduce((acc, st) => acc + Number(st.discount_amount || 0), 0),
    [filteredRegisterStudents]
  );

  const avgRegisterDiscountHTG = useMemo(
    () =>
      filteredRegisterStudents.length > 0
        ? Math.round(totalRegisterDiscountHTG / filteredRegisterStudents.length)
        : 0,
    [filteredRegisterStudents.length, totalRegisterDiscountHTG]
  );

  const categoryBreakdown = useMemo(() => {
    const counts = { bourse: 0, fratrie: 0, personnel: 0, forfait: 0 };
    filteredRegisterStudents.forEach(st => {
      const lbl = String(st.discount_label || '').toLowerCase();
      if (lbl.includes('bourse') || lbl.includes('social') || lbl.includes('excellence')) counts.bourse += 1;
      else if (lbl.includes('fratrie')) counts.fratrie += 1;
      else if (lbl.includes('collaborateur') || lbl.includes('personnel')) counts.personnel += 1;
      else counts.forfait += 1;
    });
    return counts;
  }, [filteredRegisterStudents]);

  const paginatedRegisterStudents = useMemo(() => {
    const start = (registerPage - 1) * registerPerPage;
    return filteredRegisterStudents.slice(start, start + registerPerPage);
  }, [filteredRegisterStudents, registerPage, registerPerPage]);

  const paginatedReportStudents = useMemo(() => {
    const start = (reportPage - 1) * reportPerPage;
    return filteredRegisterStudents.slice(start, start + reportPerPage);
  }, [filteredRegisterStudents, reportPage, reportPerPage]);

  const handleExportRegisterCSV = () => {
    if (registerLoading) return toast.error('Chargement en cours...');
    if (!filteredRegisterStudents.length) return toast.error('Aucune donnée à exporter.');

    const headers = hasMultipleCampuses
      ? ['Nom', 'Prénom', 'Classe', 'Campus', 'Motif', 'Montant Remise (HTG)', 'Session']
      : ['Nom', 'Prénom', 'Classe', 'Motif', 'Montant Remise (HTG)', 'Session'];

    const rows = filteredRegisterStudents.map(st => {
      const row = [
        (st.last_name || '').replace(/;/g, ' '),
        (st.first_name || '').replace(/;/g, ' '),
        (st.class?.name || 'N/A').replace(/;/g, ' '),
      ];
      if (hasMultipleCampuses) row.push(getCampusName(st.campus_id).replace(/;/g, ' '));
      row.push(
        (st.discount_label || 'Ajustement').replace(/;/g, ' '),
        String(Number(st.discount_amount || 0)),
        String(activeYear?.label || 'Active').replace(/;/g, ' ')
      );
      return row;
    });

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(';'), ...rows.map(e => e.join(';'))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    const safeSchool = school?.name ? school.name.replace(/\s+/g, '_') : 'etablissement';
    const safeCampus = effectiveCampusId ? `_${activeCampusLabel.replace(/\s+/g, '_')}` : '';
    link.setAttribute('download', `Registre_Reevaluations_${safeSchool}${safeCampus}_${activeYear?.label || 'active'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Registre CSV exporté.');
  };

  const handleExportRegisterExcel = () => {
    if (registerLoading) return toast.error('Chargement en cours...');
    if (!filteredRegisterStudents.length) return toast.error('Aucune donnée à exporter.');

    const data = filteredRegisterStudents.map((st, idx) => {
      const row: Record<string, any> = {
        'N°': idx + 1,
        [terminology.student]: formatStudentName(st.last_name || '', st.first_name || '').fullName,
        ID: st.id?.substring(0, 8) || 'N/A',
        [terminology.class]: st.class?.name || 'N/A',
      };
      if (hasMultipleCampuses) row['Campus / Annexe'] = getCampusName(st.campus_id);
      row['Motif'] = st.discount_label || 'Ajustement';
      row['Remise (HTG)'] = Number(st.discount_amount || 0);
      row['Statut'] = 'Scellé';
      row['Session'] = activeYear?.label || 'Active';
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Réévaluations');
    appendSecuritySheet(wb, { user, ipAddress });
    const safeSchool = school?.name ? school.name.replace(/\s+/g, '_') : 'etablissement';
    const safeCampus = effectiveCampusId ? `_${activeCampusLabel.replace(/\s+/g, '_')}` : '';
    XLSX.writeFile(wb, `Audit_Reevaluations_${safeSchool}${safeCampus}_${activeYear?.label || 'active'}.xlsx`);
    toast.success('Registre Excel exporté.');
  };

  const selectedCatObj = currentCategories.find(c => c.id === selectedCategory) || null;
  const isSubmitDisabled =
    isSelectedYearClosed ||
    (targetType === 'student' && (!selectedStudent || (!yearScope.isInitialOrSoleYear && !selectedStudent.isEnrolledInActiveYear))) ||
    (targetType === 'class' && !selectedClassId) ||
    !selectedCategory ||
    (selectedCategory === 'custom' && (customAmount === '' || Number(customAmount) < 0)) ||
    isSubmitting;

  return (
    <div className="max-w-7xl mx-auto space-y-3 sm:space-y-3.5 animate-in fade-in duration-300 pb-10 px-2 sm:px-3 md:px-0">
      {/* EN-TÊTE SOMBRE UNIFIÉ, COMPACT & DYNAMIQUE */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl shadow-md border border-slate-800/80 overflow-visible relative z-30 print:hidden">
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => window.history.back()}
              className="w-8 h-8 sm:w-9 sm:h-9 bg-white/10 hover:bg-white/20 transition-colors text-white/90 rounded-xl border border-white/15 flex items-center justify-center shrink-0 cursor-pointer"
              title="Retour"
              aria-label="Retour"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap text-indigo-300 font-bold text-[10px] uppercase tracking-wider leading-none">
                <ShieldCheck size={12} className="text-indigo-400 shrink-0" />
                <span>Économat</span>
                <span className="text-slate-600">•</span>
                <span className="inline-flex items-center gap-1 bg-indigo-500/20 text-indigo-100 text-[9.5px] px-2 py-0.5 rounded-full border border-indigo-400/30 font-extrabold normal-case tracking-normal">
                  <Building2 size={10} className="shrink-0" />
                  <span className="truncate max-w-[150px]">{activeCampusLabel}</span>
                </span>
                {activeYear?.label && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-emerald-300 font-extrabold normal-case tracking-normal">
                      {activeYear.label}
                    </span>
                  </>
                )}
                {!canSwitchCampus && hasMultipleCampuses && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-amber-300 bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 rounded-full normal-case tracking-normal">
                    <Lock size={9} /> Annexe verrouillée
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight truncate">
                Audit &amp; Réévaluations
              </h2>
            </div>
          </div>

          {/* KPI DYNAMIQUE INTÉGRÉ */}
          <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 self-start sm:self-auto shrink-0">
            <div
              className={`p-2 rounded-lg border ${
                activeTab === 'form'
                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
                  : 'bg-rose-500/20 text-rose-300 border-rose-400/30'
              }`}
            >
              {activeTab === 'form' ? <Award size={17} /> : <TrendingDown size={17} />}
            </div>
            <div className="text-right">
              <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                {activeTab === 'form' ? 'Actes scellés' : 'Total allégé'}
              </p>
              <p className="text-lg sm:text-xl font-black text-white font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                {formatSignedDiscount(totalRegisterDiscountHTG)}{' '}
                <span className="text-[11px] text-slate-300 font-bold font-sans">HTG</span>
              </p>
              <p className="text-[9.5px] font-semibold text-indigo-200 tabular-nums mt-0.5">
                {filteredRegisterStudents.length} bénéficiaire{filteredRegisterStudents.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>
        </div>

        {/* BARRE ONGLETS + SÉLECTEURS SESSION & CAMPUS */}
        <div className="px-3.5 sm:px-4 py-2 border-t border-white/10 bg-slate-950/30 flex flex-col lg:flex-row lg:items-center justify-between gap-2 rounded-b-2xl">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'form'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Edit3 size={13.5} className="shrink-0" />
              <span>Nouvel Acte</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('register')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Award size={13.5} className="shrink-0" />
              <span>Registre &amp; Audit</span>
              <span
                className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                  activeTab === 'register' ? 'bg-indigo-100 text-indigo-800' : 'bg-white/15 text-slate-200'
                }`}
              >
                {discountedStudents.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'report'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <FileSpreadsheet size={13.5} className="shrink-0" />
              <span>Grand Livre</span>
              <span
                className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                  activeTab === 'report' ? 'bg-indigo-100 text-indigo-800' : 'bg-white/15 text-slate-200'
                }`}
              >
                {filteredRegisterStudents.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            {allYears.length > 0 && (
              <AcademicSessionPill
                academicYears={allYears}
                selectedYearId={activeYear?.id || selectedYearId}
                onSelectYear={(yearId) => {
                  setSelectedYearId(yearId);
                  setSearchResults([]);
                  setShowSuccess(false);
                  setSelectedCategory('');
                }}
                size="xs"
                variant="pill"
                colorScheme="emerald"
                dropdownAlign="right"
              />
            )}

            {hasMultipleCampuses && canSwitchCampus && isSchoolExecutiveRole(user) && (
              <SelectPill
                value={selectedCampusFilterId}
                onChange={(val) => {
                  setSelectedCampusFilterId(val);
                  resetForm();
                }}
                options={[
                  { value: 'all', label: 'Tous les Campus', badge: campuses.length.toString() },
                  ...campuses.map(c => ({ value: c.id, label: c.name })),
                ]}
                icon={Building2}
                variant="pill"
                size="xs"
                colorScheme="indigo"
                dropdownAlign="right"
              />
            )}
          </div>
        </div>
      </div>

      {/* Bandeau lecture seule pour session clôturée */}
      {isSelectedYearClosed && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs text-amber-900 print:hidden">
          <Lock size={14} className="text-amber-600 shrink-0" />
          <span>
            Session <strong>{activeYear?.label}</strong> clôturée — consultation et export uniquement (modifications verrouillées).
          </span>
        </div>
      )}

      {/* PRINT-ONLY OFFICIAL HEADER */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Direction de l'Économat</p>
            <h1 className="text-xl font-black text-slate-900">{school?.name || 'Établissement'}</h1>
            <p className="text-xs text-slate-600">
              Grand Livre des Réévaluations &amp; Exonérations • {activeCampusLabel} • Session {activeYear?.label || 'Active'}
            </p>
          </div>
          <div className="text-right text-xs text-slate-600 font-mono">
            <p>Édité le {new Date().toLocaleDateString('fr-FR')}</p>
            <p className="font-bold text-slate-900">{filteredRegisterStudents.length} acte(s) scellé(s)</p>
          </div>
        </div>
      </div>

      {/* TAB 1: ACTE DE RÉÉVALUATION */}
      {activeTab === 'form' && (
        <div className="space-y-3">
          {/* Barre compacte de périmètre */}
          <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0">
              <Layers size={13} className="text-indigo-600 shrink-0" />
              <span>Périmètre</span>
            </div>

            <div className="grid grid-cols-3 gap-1 w-full sm:w-auto">
              {(['student', 'class', 'school'] as TargetType[]).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTargetType(t);
                    resetForm();
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all text-center whitespace-nowrap cursor-pointer ${
                    targetType === t
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/70'
                  }`}
                >
                  {t === 'student' ? terminology.student : t === 'class' ? terminology.class : 'Établissement'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Colonne gauche : Ciblage & Situation */}
            <div className="lg:col-span-7">
              <div className="bg-white rounded-xl shadow-2xs border border-slate-200/80 p-3.5 sm:p-4 space-y-3 h-full">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-1.5">
                    <UserCheck className="text-indigo-600" size={16} />
                    <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Cible</h3>
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                    {activeCampusLabel} · {activeYear?.label || 'Active'}
                  </span>
                </div>

                {targetType === 'student' && (
                  !selectedStudent ? (
                    <div className="space-y-2">
                      {/* Filtre rapide Tous / Inscrits / Réinscrits */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg">
                          {(
                            [
                              { id: 'all', label: 'Tous', count: searchEnrollmentCounts.all },
                              { id: 'enrolled', label: 'Inscrits', count: searchEnrollmentCounts.enrolled },
                              { id: 'reenrolled', label: 'Réinscrits', count: searchEnrollmentCounts.reenrolled },
                            ] as Array<{ id: SearchEnrollmentFilter; label: string; count: number }>
                          ).map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSearchEnrollmentFilter(opt.id)}
                              className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                                searchEnrollmentFilter === opt.id
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {searchTerm.trim().length >= 2 && (
                                <span
                                  className={`px-1 rounded text-[9.5px] font-mono tabular-nums ${
                                    searchEnrollmentFilter === opt.id
                                      ? 'bg-indigo-50 text-indigo-700'
                                      : 'bg-slate-200/70 text-slate-600'
                                  }`}
                                >
                                  {opt.count}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                        <span className="text-[10px] text-slate-400 font-medium">
                          Session {activeYear?.label || 'active'}
                        </span>
                      </div>

                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                        <input
                          type="text"
                          placeholder={`Rechercher ${terminology.student.toLowerCase()} (nom, prénom, ID)...`}
                          className="w-full pl-9 pr-9 py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-lg text-xs sm:text-sm font-medium outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all min-h-[38px]"
                          value={searchTerm}
                          onChange={e => setSearchTerm(e.target.value)}
                        />
                        {isSearchingStudents && (
                          <Loader2
                            size={14}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-indigo-600 animate-spin"
                          />
                        )}
                        {!isSearchingStudents && searchTerm && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchTerm('');
                              setSearchResults([]);
                              setExcludedNotEnrolledCount(0);
                              setSearchError(null);
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label="Effacer"
                          >
                            <X size={14} />
                          </button>
                        )}
                        {displayedSearchResults.length > 0 && (
                          <div className="absolute top-full left-0 right-0 z-40 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[320px] overflow-y-auto">
                            {displayedSearchResults.map(s => {
                              const isReenrolled = s.enrollmentStatus === 'reenrolled';
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => loadStudentPricing(s)}
                                  className="w-full flex justify-between items-center px-3.5 py-2 border-b border-slate-100 last:border-0 group transition-colors text-left cursor-pointer hover:bg-indigo-50"
                                >
                                  <div className="min-w-0 pr-2">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <p className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                                        {formatStudentName(s.last_name, s.first_name).fullName}
                                      </p>
                                      <span
                                        className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md border whitespace-nowrap ${
                                          isReenrolled
                                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        }`}
                                      >
                                        {isReenrolled ? 'Réinscrit' : 'Inscrit'}
                                      </span>
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                                      {s.class?.name || s.baseClass?.name || 'Classe non définie'}
                                      {hasMultipleCampuses ? ` • ${getCampusName(s.campus_id)}` : ''}
                                    </p>
                                  </div>
                                  <ArrowRight
                                    size={14}
                                    className="text-slate-300 group-hover:text-indigo-600 transition-transform group-hover:translate-x-0.5 shrink-0"
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {searchError && (
                        <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                          <ShieldAlert size={13} className="shrink-0" />
                          <span>{searchError}</span>
                        </p>
                      )}
                      {!isSearchingStudents && !searchError && searchTerm.trim().length >= 2 && displayedSearchResults.length === 0 && (
                        <p className="text-[11px] text-slate-400 px-1">
                          {searchEnrollmentFilter === 'enrolled' && searchEnrollmentCounts.reenrolled > 0
                            ? `Aucun nouvel inscrit (${searchEnrollmentCounts.reenrolled} réinscrit${searchEnrollmentCounts.reenrolled > 1 ? 's' : ''} disponible${searchEnrollmentCounts.reenrolled > 1 ? 's' : ''} sous « Réinscrits »).`
                            : searchEnrollmentFilter === 'reenrolled' && searchEnrollmentCounts.enrolled > 0
                              ? `Aucun réinscrit (${searchEnrollmentCounts.enrolled} inscrit${searchEnrollmentCounts.enrolled > 1 ? 's' : ''} disponible${searchEnrollmentCounts.enrolled > 1 ? 's' : ''} sous « Inscrits »).`
                              : excludedNotEnrolledCount > 0
                                ? `Aucun inscrit ni réinscrit sur ${activeYear?.label || 'cette session'} (${excludedNotEnrolledCount} dossier${excludedNotEnrolledCount > 1 ? 's' : ''} non inscrit${excludedNotEnrolledCount > 1 ? 's' : ''} exclu${excludedNotEnrolledCount > 1 ? 's' : ''}).`
                                : `Aucun inscrit ni réinscrit trouvé dans ${activeCampusLabel}.`}
                        </p>
                      )}
                      {!isSearchingStudents && !searchError && searchTerm.trim().length >= 2 && displayedSearchResults.length > 0 && excludedNotEnrolledCount > 0 && (
                        <p className="text-[10.5px] text-slate-400 px-1">
                          {excludedNotEnrolledCount} profil{excludedNotEnrolledCount > 1 ? 's' : ''} non inscrit{excludedNotEnrolledCount > 1 ? 's' : ''} sur {activeYear?.label || 'cette session'} exclu{excludedNotEnrolledCount > 1 ? 's' : ''}.
                        </p>
                      )}
                      {searchTerm.trim().length < 2 && (
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-50/80 border border-dashed border-slate-200 rounded-lg px-3 py-2.5">
                          <Search size={13} className="shrink-0 text-slate-400" />
                          <span>
                            Recherche les <strong className="text-slate-600">inscrits</strong> et{' '}
                            <strong className="text-slate-600">réinscrits</strong> éligibles sur{' '}
                            <strong className="text-slate-600">{activeYear?.label || 'la session active'}</strong>.
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="px-3.5 py-3 rounded-xl text-white bg-gradient-to-r from-indigo-600 to-indigo-700 flex items-center justify-between gap-2 shadow-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 bg-white/20 rounded-lg flex items-center justify-center font-black text-base border border-white/20 shrink-0">
                            {(selectedStudent.last_name || '?').charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold leading-tight truncate">
                              {formatStudentName(selectedStudent.last_name, selectedStudent.first_name).fullName}
                            </h4>
                            <p className="text-[11px] text-indigo-100 truncate mt-0.5">
                              {selectedStudent.class?.name || `${terminology.class} N/D`}
                              {hasMultipleCampuses ? ` • ${getCampusName(selectedStudent.campus_id)}` : ''}
                              {' • '}
                              <span className="font-mono">ID-{String(selectedStudent.id).substring(0, 8)}</span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={resetForm}
                          className="p-1.5 hover:bg-white/20 rounded-lg transition-colors text-white shrink-0 cursor-pointer"
                          title="Changer d'élève"
                        >
                          <X size={16} />
                        </button>
                      </div>

                      {isLoadingStudent ? (
                        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                          <Loader2 size={15} className="animate-spin text-indigo-600" />
                          Calcul du contrat...
                        </div>
                      ) : (
                        <>
                          {!yearScope.isInitialOrSoleYear && !selectedStudent.isEnrolledInActiveYear && (
                            <div className="bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg flex items-center gap-2 text-rose-800 text-xs font-semibold">
                              <ShieldAlert size={15} className="text-rose-600 shrink-0" />
                              Non inscrit(e) sur la session {activeYear?.label || 'active'} — réévaluation bloquée.
                            </div>
                          )}

                          {selectedStudent.hasExistingDiscount && (
                            <div className="bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-amber-900">
                              <div className="flex items-center gap-2 min-w-0">
                                <ShieldAlert size={15} className="text-amber-600 shrink-0" />
                                <p className="text-xs font-semibold truncate">
                                  Remise active :{' '}
                                  <strong className="font-mono tabular-nums">
                                    -{Number(selectedStudent.existingDiscountAmount).toLocaleString()} HTG
                                  </strong>
                                  <span className="text-amber-700 font-normal">
                                    {' '}({selectedStudent.existingDiscountLabel || 'Ajustement'})
                                  </span>
                                </p>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-3 gap-2">
                            <div className="bg-slate-50 px-3 py-2 rounded-lg border border-slate-200/80">
                              <p className="text-[9.5px] font-bold text-slate-500 uppercase tracking-wider">Contrat brut</p>
                              <p className="text-sm font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                                {Number(selectedStudent.initialTotal || 0).toLocaleString()}
                                <span className="text-[10px] font-sans font-semibold text-slate-400 ml-1">HTG</span>
                              </p>
                            </div>
                            <div className="bg-emerald-50/70 px-3 py-2 rounded-lg border border-emerald-200/80">
                              <p className="text-[9.5px] font-bold text-emerald-700 uppercase tracking-wider">Encaissé</p>
                              <p className="text-sm font-black text-emerald-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                                {Number(selectedStudent.paidAmount || 0).toLocaleString()}
                                <span className="text-[10px] font-sans font-semibold text-emerald-600/70 ml-1">HTG</span>
                              </p>
                            </div>
                            <div className="bg-indigo-50/70 px-3 py-2 rounded-lg border border-indigo-200/80">
                              <p className="text-[9.5px] font-bold text-indigo-700 uppercase tracking-wider">Reste dû</p>
                              <p className="text-sm font-black text-indigo-950 font-mono tabular-nums whitespace-nowrap mt-0.5">
                                {Number(selectedStudent.detteRestanteReelle || 0).toLocaleString()}
                                <span className="text-[10px] font-sans font-semibold text-indigo-600/70 ml-1">HTG</span>
                              </p>
                            </div>
                          </div>

                          <div className="bg-slate-50/80 border border-slate-200/80 px-3 py-2.5 rounded-lg text-xs space-y-1.5">
                            <div className="flex items-center justify-between border-b border-slate-200/70 pb-1">
                              <span className="font-bold text-slate-600 uppercase text-[9.5px] tracking-wider">
                                Détail contrat · 1 USD = {selectedStudent.exchangeRate || 135} HTG
                              </span>
                              <span className="text-[11px] font-black text-indigo-700 font-mono tabular-nums">
                                Net : {Number(selectedStudent.netContractTotal || 0).toLocaleString()} HTG
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                              <div>
                                <span className="text-[9.5px] text-slate-400 block">
                                  {selectedStudent.hasPreviousEnrollment ? 'Réinscription' : 'Inscription'}
                                </span>
                                <span className="font-bold text-slate-800 font-mono tabular-nums">
                                  {Number(selectedStudent.admissionTotal || 0).toLocaleString()} G
                                </span>
                                {selectedStudent.admUSD > 0 && (
                                  <span className="text-[9px] text-indigo-600 font-mono block">${selectedStudent.admUSD}</span>
                                )}
                              </div>
                              <div>
                                <span className="text-[9.5px] text-slate-400 block">Scolarité</span>
                                <span className="font-bold text-slate-800 font-mono tabular-nums">
                                  {Number(selectedStudent.tuitionTotal || 0).toLocaleString()} G
                                </span>
                                {selectedStudent.tuiUSD > 0 && (
                                  <span className="text-[9px] text-slate-500 font-mono block">${selectedStudent.tuiUSD}</span>
                                )}
                              </div>
                              {Number(selectedStudent.miscTotal || 0) > 0 && (
                                <div>
                                  <span className="text-[9.5px] text-slate-400 block">Frais divers</span>
                                  <span className="font-bold text-slate-800 font-mono tabular-nums">
                                    {Number(selectedStudent.miscTotal || 0).toLocaleString()} G
                                  </span>
                                  {selectedStudent.miscUSD > 0 && (
                                    <span className="text-[9px] text-indigo-600 font-mono block">${selectedStudent.miscUSD}</span>
                                  )}
                                </div>
                              )}
                              {Number(selectedStudent.adHocFeesTotal || 0) > 0 && (
                                <div>
                                  <span className="text-[9.5px] text-slate-400 block">Campagnes</span>
                                  <span className="font-bold text-slate-800 font-mono tabular-nums">
                                    {Number(selectedStudent.adHocFeesTotal || 0).toLocaleString()} G
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )
                )}

                {targetType === 'class' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <GraduationCap size={13} className="text-indigo-600" />
                        <span>{terminology.class} cible</span>
                      </label>
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md border border-indigo-100 tabular-nums">
                        {classes.length} {classes.length > 1 ? terminology.classes.toLowerCase() : terminology.class.toLowerCase()}
                      </span>
                    </div>
                    <ClassSelectorPill
                      classes={classes}
                      selectedClassId={selectedClassId}
                      onSelectClass={classId => setSelectedClassId(classId)}
                      allowAll={false}
                      emptyLabel={`Choisir une ${terminology.class.toLowerCase()}`}
                      variant="field"
                      size="md"
                      colorScheme="indigo"
                      className="w-full"
                    />
                    {selectedClassId && (
                      <div className="px-3 py-2 bg-indigo-50/70 border border-indigo-100 rounded-lg flex items-center justify-between text-xs">
                        <span className="text-indigo-900 font-semibold">Effectif inscrit ({activeYear?.label})</span>
                        <span className="font-black font-mono tabular-nums text-indigo-700">
                          {bulkPreviewLoading ? '...' : `${bulkTargetCount ?? 0} ${terminology.students.toLowerCase()}`}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {targetType === 'school' && (
                  <div className="px-3.5 py-3 bg-rose-50 border border-rose-200/80 rounded-xl flex items-start gap-2.5">
                    <div className="p-2 bg-rose-100 text-rose-600 rounded-lg shrink-0">
                      <ShieldAlert size={17} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-rose-900 font-bold text-xs uppercase tracking-wider">Portée globale</h4>
                        <span className="text-[10px] font-black font-mono tabular-nums bg-white text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md">
                          {bulkPreviewLoading ? '...' : `${bulkTargetCount ?? 0} ciblé(s)`}
                        </span>
                      </div>
                      <p className="text-rose-700 text-[11px] leading-snug">
                        S'applique à tous les {terminology.students.toLowerCase()} inscrit(e)s ({activeCampusLabel} · {activeYear?.label || 'Active'}).
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Colonne droite : Ajustement & Calcul */}
            <div className="lg:col-span-5">
              <div className="bg-white rounded-xl shadow-2xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col h-full">
                {showSuccess ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center space-y-2.5 py-6 animate-in zoom-in duration-150">
                    <div className="w-11 h-11 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center">
                      <CheckCircle2 size={22} />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">Acte scellé</h3>
                      <p className="text-slate-500 text-xs mt-0.5">Balance mise à jour pour {activeYear?.label || 'la session'}.</p>
                    </div>
                    <button
                      type="button"
                      onClick={resetForm}
                      className="px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
                    >
                      Nouvel acte
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="flex flex-col gap-3 flex-1 justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="text-amber-500" size={15} />
                          <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Ajustement</h3>
                        </div>
                        {targetType === 'student' && selectedStudent && (
                          <span className="text-[10px] font-bold text-slate-500 font-mono tabular-nums">
                            Base :{' '}
                            {(scholarshipRegime === 'complete'
                              ? Number(selectedStudent.tuitionTotal || 0) + Number(selectedStudent.miscTotal || 0)
                              : Number(selectedStudent.tuitionTotal || 0)
                            ).toLocaleString()}{' '}
                            HTG
                          </span>
                        )}
                      </div>

                      {/* Assiette */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setScholarshipRegime('standard');
                            setSelectedCategory('');
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                            scholarshipRegime === 'standard'
                              ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500/20 text-indigo-950'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <GraduationCap size={13} className={scholarshipRegime === 'standard' ? 'text-indigo-600' : 'text-slate-400'} />
                            Scolarité seule
                          </span>
                          {targetType === 'student' && selectedStudent ? (
                            <span className="text-[10px] font-mono font-bold text-indigo-700 block mt-0.5 tabular-nums">
                              {Number(selectedStudent.tuitionTotal || 0).toLocaleString()} HTG
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 block mt-0.5">Hors frais divers</span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setScholarshipRegime('complete');
                            setSelectedCategory('');
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                            scholarshipRegime === 'complete'
                              ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500/20 text-amber-950'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <Layers size={13} className={scholarshipRegime === 'complete' ? 'text-amber-600' : 'text-slate-400'} />
                            Contrat global
                          </span>
                          {targetType === 'student' && selectedStudent ? (
                            <span className="text-[10px] font-mono font-bold text-amber-700 block mt-0.5 tabular-nums">
                              {(Number(selectedStudent.tuitionTotal || 0) + Number(selectedStudent.miscTotal || 0)).toLocaleString()} HTG
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 block mt-0.5">Scolarité + divers</span>
                          )}
                        </button>
                      </div>

                      {/* Motif : pills compactes + libellé exact sélectionné */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <Award size={12} className="text-indigo-600" />
                          <span>Motif</span>
                        </label>
                        <div className="flex flex-wrap gap-1">
                          {currentCategories.map(cat => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setSelectedCategory(cat.id)}
                              disabled={
                                isSelectedYearClosed ||
                                (targetType === 'student' && (!selectedStudent || (!yearScope.isInitialOrSoleYear && !selectedStudent.isEnrolledInActiveYear))) ||
                                (targetType === 'class' && !selectedClassId)
                              }
                              className={`text-[10.5px] px-2.5 py-1 rounded-lg font-bold transition-all border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                selectedCategory === cat.id
                                  ? cat.id === 'reset'
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {cat.badge}
                            </button>
                          ))}
                        </div>
                        {selectedCatObj && (
                          <p className="text-[11px] text-slate-500 px-0.5">
                            <span className="font-semibold text-slate-700">{selectedCatObj.label}</span>
                          </p>
                        )}
                      </div>

                      {/* Montant forfaitaire */}
                      {selectedCategory === 'custom' && (
                        <div className="space-y-1.5 p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-lg">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-amber-900 uppercase tracking-wider">
                              Montant à déduire (HTG)
                            </label>
                            {eligibleBaseAmount > 0 && (
                              <span className="text-[10px] text-amber-700 font-mono tabular-nums">
                                Max : {eligibleBaseAmount.toLocaleString()}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              max={eligibleBaseAmount > 0 ? eligibleBaseAmount : undefined}
                              required
                              className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-sm font-black text-amber-950 outline-none focus:ring-2 focus:ring-amber-500/30 font-mono tabular-nums"
                              placeholder="ex: 10000"
                              value={customAmount}
                              onChange={e => {
                                const val = parseFloat(e.target.value);
                                setCustomAmount(val < 0 ? '0' : e.target.value);
                              }}
                            />
                            <DollarSign className="absolute right-2.5 top-1/2 -translate-y-1/2 text-amber-600" size={14} />
                          </div>
                          {eligibleBaseAmount > 0 && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {[5000, 10000, 15000, eligibleBaseAmount]
                                .filter((v, i, arr) => v <= eligibleBaseAmount && arr.indexOf(v) === i)
                                .map(val => (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => setCustomAmount(String(val))}
                                    className={`text-[10px] px-1.5 py-0.5 rounded border font-mono font-bold transition-all cursor-pointer ${
                                      customAmount === String(val)
                                        ? 'bg-amber-600 text-white border-amber-600'
                                        : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                                    }`}
                                  >
                                    {val === eligibleBaseAmount ? 'Totalité' : `${val.toLocaleString()} G`}
                                  </button>
                                ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Aperçu étudiant */}
                      {targetType === 'student' && selectedStudent && (
                        <div className="space-y-1.5">
                          {isCapped && (
                            <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2 text-[11px] text-amber-900">
                              <ShieldAlert size={13} className="text-amber-600 shrink-0" />
                              <span>
                                Plafonné à <strong className="font-mono">{eligibleBaseAmount.toLocaleString()} HTG</strong> (demandé : {originalDiscountValue.toLocaleString()} HTG).
                              </span>
                            </div>
                          )}

                          <div className="bg-slate-900 px-3.5 py-3 rounded-xl space-y-2 text-white">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-[9.5px] font-bold text-indigo-300 uppercase tracking-wider">Contrat net</p>
                                <p className="text-xl font-black font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                                  {finalTotal.toLocaleString()} <span className="text-[11px] font-sans font-semibold text-slate-400">HTG</span>
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Nouveau reste</p>
                                <p className="text-base font-black text-amber-400 font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                                  {newRemainingDebt.toLocaleString()} <span className="text-[10px] font-sans font-semibold text-amber-300/80">HTG</span>
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                              <span className={`text-[10.5px] font-bold ${discountValue > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                                {discountSummaryLabel}
                              </span>
                              <span className={`font-mono font-black tabular-nums whitespace-nowrap ${discountValue > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                                {formatSignedDiscount(discountValue)} HTG
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Aperçu global */}
                      {targetType !== 'student' && selectedCategory && (
                        <div className="bg-indigo-50/80 px-3 py-2.5 rounded-lg border border-indigo-100 flex items-center justify-between text-xs">
                          <span className="text-indigo-900 font-semibold">{selectedCatObj?.groupLabel || 'Ajustement'}</span>
                          <span className="text-indigo-700 font-black font-mono tabular-nums">
                            {selectedCategory === 'reset'
                              ? '0 HTG (plein tarif)'
                              : selectedCategory === 'custom'
                                ? `${Number(parseFloat(customAmount || '0')).toLocaleString()} HTG`
                                : `${selectedCatObj?.value ?? 0}%`}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitDisabled}
                      className="w-full py-2.5 bg-indigo-600 text-white font-bold rounded-xl shadow-xs hover:bg-emerald-600 transition-colors disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none flex items-center justify-center gap-2 text-xs uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <Loader2 className="animate-spin" size={15} />
                      ) : (
                        <>
                          <ShieldCheck size={15} /> Sceller l'acte
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REGISTRE & AUDIT */}
      {activeTab === 'register' && (
        <div className="space-y-3 animate-in fade-in duration-150">
          {/* KPI compacts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Total remises</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {formatSignedDiscount(totalRegisterDiscountHTG)}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">HTG</span>
                </p>
              </div>
              <div className="p-2 bg-rose-50 text-rose-600 rounded-lg border border-rose-100 shrink-0">
                <TrendingDown size={16} />
              </div>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Bénéficiaires</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {filteredRegisterStudents.length}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">
                    {terminology.students.toLowerCase()}
                  </span>
                </p>
              </div>
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-100 shrink-0">
                <Users size={16} />
              </div>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Moyenne / {terminology.student}</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {avgRegisterDiscountHTG.toLocaleString()}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">HTG</span>
                </p>
              </div>
              <div className="p-2 bg-amber-50 text-amber-600 rounded-lg border border-amber-100 shrink-0">
                <Award size={16} />
              </div>
            </div>
          </div>

          {/* Barre de filtres compacte sur une ligne */}
          <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                placeholder={`Rechercher ${terminology.student.toLowerCase()}, ID, motif...`}
                className="w-full pl-8 pr-3 h-9 bg-slate-50 text-slate-900 border border-slate-200 rounded-lg text-xs font-medium outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                value={registerSearchTerm}
                onChange={e => setRegisterSearchTerm(e.target.value)}
              />
            </div>

            <ClassSelectorPill
              classes={classes}
              selectedClassId={registerClassFilter}
              onSelectClass={classId => setRegisterClassFilter(classId)}
              allowAll={true}
              allLabel={`Toutes les ${terminology.classes.toLowerCase()}`}
              variant="pill"
              size="sm"
              colorScheme="indigo"
            />

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={fetchRegisterData}
                className="w-9 h-9 text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center cursor-pointer"
                title="Rafraîchir"
              >
                <RefreshCcw size={14} className={registerLoading ? 'animate-spin text-indigo-600' : ''} />
              </button>
              <button
                type="button"
                onClick={handleExportRegisterExcel}
                disabled={registerLoading || !filteredRegisterStudents.length}
                className="h-9 px-3 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet size={13} /> Excel
              </button>
              <button
                type="button"
                onClick={handleExportRegisterCSV}
                disabled={registerLoading || !filteredRegisterStudents.length}
                className="h-9 px-3 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileText size={13} /> CSV
              </button>
            </div>
          </div>

          {/* Tableau Audit */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
            {registerLoading ? (
              <div className="py-6">
                <FluidLoadingState message="Chargement du registre..." />
                <SkeletonTable rows={5} />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-slate-200 text-[10px] font-bold uppercase tracking-wider">
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">{terminology.student}</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">{terminology.class}</th>
                        {hasMultipleCampuses && <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Campus</th>}
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Motif</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right whitespace-nowrap">Remise</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right whitespace-nowrap w-[84px]">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                      {paginatedRegisterStudents.map(st => (
                        <tr key={st.id} className="hover:bg-indigo-50/30 transition-colors">
                          <td className="px-3.5 py-2">
                            <div className="flex items-center gap-2">
                              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 font-bold flex items-center justify-center text-[11px] shrink-0">
                                {(st.last_name || '?').charAt(0)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">
                                  {formatStudentName(st.last_name, st.first_name).fullName}
                                </p>
                                <p className="text-[10px] text-slate-400 font-mono">ID-{String(st.id).substring(0, 8)}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3.5 py-2 whitespace-nowrap font-semibold text-slate-800">
                            {st.class?.name || 'N/D'}
                          </td>
                          {hasMultipleCampuses && (
                            <td className="px-3.5 py-2 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md text-[11px] font-semibold">
                                <Building2 className="w-3 h-3 text-slate-400" />
                                {getCampusName(st.campus_id)}
                              </span>
                            </td>
                          )}
                          <td className="px-3.5 py-2">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md text-[11px] font-bold border border-amber-200/70">
                              <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="truncate max-w-[260px]">{st.discount_label || 'Ajustement'}</span>
                            </span>
                          </td>
                          <td className="px-3.5 py-2 text-right whitespace-nowrap font-mono font-black text-rose-600 tabular-nums">
                            {formatSignedDiscount(st.discount_amount)} HTG
                          </td>
                          <td className="px-3.5 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={isSelectedYearClosed}
                                onClick={() => {
                                  if (isSelectedYearClosed) return;
                                  setActiveTab('form');
                                  setTargetType('student');
                                  setShowSuccess(false);
                                  loadStudentPricing(st);
                                }}
                                className="w-7 h-7 inline-flex items-center justify-center text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                title={isSelectedYearClosed ? 'Session clôturée' : 'Modifier'}
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                disabled={isSelectedYearClosed}
                                onClick={() => {
                                  if (isSelectedYearClosed) return;
                                  setResetModalStudent(st);
                                }}
                                className="w-7 h-7 inline-flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                title={isSelectedYearClosed ? 'Session clôturée' : 'Annuler la remise'}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredRegisterStudents.length === 0 && (
                        <tr>
                          <td colSpan={hasMultipleCampuses ? 6 : 5} className="py-10 text-center">
                            <Award size={28} className="mx-auto text-slate-200 mb-1.5" />
                            <p className="text-xs font-bold text-slate-400">Aucune réévaluation pour ce filtre</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredRegisterStudents.length > 0 && (
                  <TablePagination
                    currentPage={registerPage}
                    totalItems={filteredRegisterStudents.length}
                    itemsPerPage={registerPerPage}
                    onPageChange={setRegisterPage}
                    onItemsPerPageChange={setRegisterPerPage}
                    itemsPerPageOptions={[10, 25, 50, 100]}
                    itemLabel="dossiers"
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GRAND LIVRE */}
      {activeTab === 'report' && (
        <div className="space-y-3 animate-in fade-in duration-150">
          {/* KPI compacts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 print:hidden">
            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Volume allégé</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {formatSignedDiscount(totalRegisterDiscountHTG)}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">HTG</span>
                </p>
              </div>
              <div className="p-2 bg-rose-50 text-rose-600 rounded-lg border border-rose-100 shrink-0">
                <TrendingDown size={16} />
              </div>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Actes scellés</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {filteredRegisterStudents.length}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">
                    {terminology.students.toLowerCase()}
                  </span>
                </p>
              </div>
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-100 shrink-0">
                <Users size={16} />
              </div>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
              <div>
                <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">Moyenne / {terminology.student}</p>
                <p className="text-xl font-black text-slate-900 font-mono tabular-nums whitespace-nowrap mt-0.5">
                  {avgRegisterDiscountHTG.toLocaleString()}{' '}
                  <span className="text-[11px] font-sans font-semibold text-slate-400">HTG</span>
                </p>
              </div>
              <div className="p-2 bg-amber-50 text-amber-600 rounded-lg border border-amber-100 shrink-0">
                <Award size={16} />
              </div>
            </div>
          </div>

          {/* Barre de filtres compacte sur une ligne */}
          <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center gap-2 print:hidden">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                placeholder={`Filtrer par ${terminology.student.toLowerCase()}, ID, motif...`}
                className="w-full pl-8 pr-3 h-9 bg-slate-50 text-slate-900 border border-slate-200 rounded-lg text-xs font-medium outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                value={registerSearchTerm}
                onChange={e => setRegisterSearchTerm(e.target.value)}
              />
            </div>

            <ClassSelectorPill
              classes={classes}
              selectedClassId={registerClassFilter}
              onSelectClass={classId => setRegisterClassFilter(classId)}
              allowAll={true}
              allLabel={`Toutes les ${terminology.classes.toLowerCase()}`}
              variant="pill"
              size="sm"
              colorScheme="indigo"
            />

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={fetchRegisterData}
                className="w-9 h-9 text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center cursor-pointer"
                title="Rafraîchir"
              >
                <RefreshCcw size={14} className={registerLoading ? 'animate-spin text-indigo-600' : ''} />
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3 bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Printer size={13} /> Imprimer
              </button>
              <button
                type="button"
                onClick={handleExportRegisterExcel}
                disabled={registerLoading || !filteredRegisterStudents.length}
                className="h-9 px-3 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet size={13} /> Excel
              </button>
              <button
                type="button"
                onClick={handleExportRegisterCSV}
                disabled={registerLoading || !filteredRegisterStudents.length}
                className="h-9 px-3 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileText size={13} /> CSV
              </button>
            </div>
          </div>

          {/* Tableau Grand Livre */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden print:border-none print:shadow-none">
            <div className="px-3.5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2 min-w-0">
                <FileSpreadsheet size={15} className="text-indigo-600 shrink-0" />
                <h3 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                  Grand Livre des Dérogations
                </h3>
                <span className="text-[11px] text-slate-500 hidden sm:inline">
                  • {activeCampusLabel} • {activeYear?.label || 'Active'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {categoryBreakdown.bourse > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-md tabular-nums">
                    Bourses : {categoryBreakdown.bourse}
                  </span>
                )}
                {categoryBreakdown.fratrie > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded-md tabular-nums">
                    Fratrie : {categoryBreakdown.fratrie}
                  </span>
                )}
                {categoryBreakdown.personnel > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-100 rounded-md tabular-nums">
                    Personnel : {categoryBreakdown.personnel}
                  </span>
                )}
                {categoryBreakdown.forfait > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200/70 rounded-md tabular-nums">
                    Forfait : {categoryBreakdown.forfait}
                  </span>
                )}
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md tabular-nums">
                  {filteredRegisterStudents.length} acte{filteredRegisterStudents.length > 1 ? 's' : ''}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-slate-200 text-[10px] font-bold uppercase tracking-wider">
                    <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap w-10">N°</th>
                    <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">{terminology.student}</th>
                    <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">{terminology.class}</th>
                    {hasMultipleCampuses && <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Campus</th>}
                    <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Motif</th>
                    <th scope="col" className="px-3.5 py-2.5 text-right whitespace-nowrap">Montant</th>
                    <th scope="col" className="px-3.5 py-2.5 text-center whitespace-nowrap w-24">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginatedReportStudents.map((st, idx) => (
                    <tr key={st.id} className="hover:bg-slate-50 transition-colors print:hidden">
                      <td className="px-3.5 py-2 font-mono font-bold text-slate-400">
                        {(reportPage - 1) * reportPerPage + idx + 1}
                      </td>
                      <td className="px-3.5 py-2">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-[11px] shrink-0">
                            {(st.last_name || '?').charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">
                              {formatStudentName(st.last_name, st.first_name).fullName}
                            </p>
                            <p className="text-[10px] text-slate-400 font-mono">ID-{String(st.id).substring(0, 8)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap font-semibold text-slate-800">
                        {st.class?.name || 'N/D'}
                      </td>
                      {hasMultipleCampuses && (
                        <td className="px-3.5 py-2 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md text-[11px] font-semibold">
                            <Building2 className="w-3 h-3 text-slate-400" />
                            {getCampusName(st.campus_id)}
                          </span>
                        </td>
                      )}
                      <td className="px-3.5 py-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md text-[11px] font-bold border border-indigo-100">
                          <Award className="w-3 h-3 text-indigo-600 shrink-0" />
                          <span className="truncate max-w-[260px]">{st.discount_label || 'Ajustement'}</span>
                        </span>
                      </td>
                      <td className="px-3.5 py-2 text-right whitespace-nowrap font-mono font-black text-rose-600 tabular-nums">
                        {formatSignedDiscount(st.discount_amount)} HTG
                      </td>
                      <td className="px-3.5 py-2 text-center whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <Check size={10} /> Scellé
                        </span>
                      </td>
                    </tr>
                  ))}

                  {/* Full unfiltered-by-page rows shown ONLY when printing */}
                  {filteredRegisterStudents.map((st, idx) => (
                    <tr key={`print-${st.id}`} className="hidden print:table-row">
                      <td className="px-3 py-1.5 font-mono text-slate-600">{idx + 1}</td>
                      <td className="px-3 py-1.5 font-bold text-slate-900">
                        {formatStudentName(st.last_name, st.first_name).fullName}
                      </td>
                      <td className="px-3 py-1.5">{st.class?.name || 'N/D'}</td>
                      {hasMultipleCampuses && <td className="px-3 py-1.5">{getCampusName(st.campus_id)}</td>}
                      <td className="px-3 py-1.5">{st.discount_label || 'Ajustement'}</td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatSignedDiscount(st.discount_amount)} HTG
                      </td>
                      <td className="px-3 py-1.5 text-center text-[10px] font-bold">Scellé</td>
                    </tr>
                  ))}

                  {filteredRegisterStudents.length === 0 && (
                    <tr>
                      <td colSpan={hasMultipleCampuses ? 7 : 6} className="py-10 text-center text-slate-400">
                        <Award size={28} className="mx-auto text-slate-200 mb-1.5" />
                        <p className="font-bold text-xs">Aucune entrée pour ce filtre</p>
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredRegisterStudents.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-50 font-black text-slate-900 border-t-2 border-slate-200">
                      <td colSpan={hasMultipleCampuses ? 5 : 4} className="px-3.5 py-2.5 text-right uppercase text-[11px]">
                        Total général
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-sm text-rose-600 whitespace-nowrap tabular-nums">
                        {formatSignedDiscount(totalRegisterDiscountHTG)} HTG
                      </td>
                      <td className="px-3.5 py-2.5 text-center text-[10px] text-slate-500 font-mono whitespace-nowrap">
                        {filteredRegisterStudents.length} dossier{filteredRegisterStudents.length > 1 ? 's' : ''}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {filteredRegisterStudents.length > 0 && (
              <div className="print:hidden">
                <TablePagination
                  currentPage={reportPage}
                  totalItems={filteredRegisterStudents.length}
                  itemsPerPage={reportPerPage}
                  onPageChange={setReportPage}
                  onItemsPerPageChange={setReportPerPage}
                  itemsPerPageOptions={[10, 25, 50, 100]}
                  itemLabel="dossiers"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: Confirmation d'Acte */}
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={executeSubmit}
        title="Confirmer la réévaluation"
        type={targetType === 'school' ? 'danger' : 'info'}
        confirmLabel="Confirmer et sceller"
        cancelLabel="Annuler"
        isLoading={isSubmitting}
      >
        <div className="space-y-3">
          <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="text-amber-600 shrink-0 mt-0.5" size={18} />
            <p className="text-xs text-amber-900 font-medium leading-relaxed">
              {targetType === 'student'
                ? `Remplacer la remise existante par ${discountValue.toLocaleString()} HTG pour la session ${activeYear?.label || 'active'} ?`
                : targetType === 'class'
                  ? `Appliquer « ${selectedCatObj?.label} » à toute la ${terminology.class.toLowerCase()} (${bulkTargetCount ?? 0} ${terminology.students.toLowerCase()}) — ${activeCampusLabel} · ${activeYear?.label || 'Active'} ?`
                  : `Appliquer « ${selectedCatObj?.label} » à tous les ${terminology.students.toLowerCase()} (${bulkTargetCount ?? 0}) de ${activeCampusLabel} · ${activeYear?.label || 'Active'} ?`}
            </p>
          </div>
        </div>
      </Modal>

      {/* MODAL 2: Annulation d'une remise */}
      <Modal
        isOpen={!!resetModalStudent}
        onClose={() => setResetModalStudent(null)}
        onConfirm={handleCancelStudentDiscount}
        title="Annuler la remise"
        type="danger"
        confirmLabel="Rétablir 0 HTG"
        cancelLabel="Conserver"
        isLoading={isSubmitting}
      >
        {resetModalStudent && (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-700 leading-relaxed">
              Retirer la remise de{' '}
              <strong className="font-mono">{Number(resetModalStudent.discount_amount).toLocaleString()} HTG</strong> pour{' '}
              <strong>{formatStudentName(resetModalStudent.last_name, resetModalStudent.first_name).fullName}</strong>{' '}
              (session {activeYear?.label || 'active'}) ?
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default DiscountManagementView;
