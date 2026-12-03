import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserProfile, SchoolType } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import { formatFullName } from '../utils/formatters';
import {
  BookOpen,
  TrendingUp,
  Receipt,
  Wallet,
  GraduationCap,
  ChevronRight,
  Clock,
  Smartphone,
  Search,
  Award,
  CheckCircle2,
  Calendar,
  User,
  X,
  ArrowUpRight,
  CalendarCheck,
  CheckSquare,
  UserCircle,
  Sparkles,
  RefreshCw,
  ArrowLeft
} from 'lucide-react';

interface StudentDashboardGridProps {
  user: UserProfile;
  student: any;
  studentStats: {
    className: string;
    attendanceRate: number;
    attendanceTotal?: number;
    attendancePresent?: number;
    attendanceAbsent?: number;
    attendanceLate?: number;
    attendanceExcused?: number;
    averageGrade: number;
    averageScale?: number;
    paymentsStatus: string;
    globalDebt: number;
    totalPaid: number;
    totalDue: number;
    admissionExpected: number;
    admissionPaid: number;
    admissionBalance: number;
    tuitionExpected: number;
    tuitionPaid: number;
    tuitionBalance: number;
    miscExpected?: number;
    miscPaid?: number;
    miscBalance?: number;
    campaignsExpected: number;
    campaignsPaid: number;
    campaignsBalance: number;
    hasCampaigns: boolean;
    discountAmount: number;
    wallet_balance_htg: number;
    wallet_balance_usd: number;
  };
  courses: any[];
  grades: any[];
  schedule?: any[];
  homeworks?: any[];
  onOpenWalletTopUp: () => void;
  academicYearLabel?: string;
  selectedSession?: any;
  activeSession?: any;
  onSelectSession?: (yearId: string) => void;
  isEnrolledInSelectedSession?: boolean;
  previousSessionArrears?: number;
  isSwitchingSession?: boolean;
}

const WEEK_DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const SCHOOL_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

export const StudentDashboardGrid: React.FC<StudentDashboardGridProps> = ({
  student,
  studentStats,
  courses,
  grades,
  schedule = [],
  homeworks = [],
  onOpenWalletTopUp,
  academicYearLabel,
  selectedSession,
  activeSession,
  onSelectSession,
  isEnrolledInSelectedSession = true,
  previousSessionArrears = 0,
  isSwitchingSession = false
}) => {
  const navigate = useNavigate();
  const { terminology, school } = useSchool();

  const schoolType = (school?.school_type as SchoolType) || SchoolType.CLASSIC;
  const isUniversity = schoolType === SchoolType.UNIVERSITY;
  const isProfessional = schoolType === SchoolType.PROFESSIONAL;

  const shortSubjectsLabel = isUniversity
    ? 'Cours (UE)'
    : isProfessional
    ? 'Modules'
    : 'Matières';

  const gradesActionLabel = isUniversity || isProfessional ? 'Relevés' : 'Bulletins';
  const studentLower = terminology.student.toLowerCase();
  const classLower = terminology.class.toLowerCase();
  const subjectLower = terminology.subject.toLowerCase();
  const teacherLower = terminology.teacher.toLowerCase();
  const matricule = student?.reference_number || student?.code || '';

  // Interactive filters
  const [courseSearch, setCourseSearch] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('ALL');
  const [selectedCourseDetail, setSelectedCourseDetail] = useState<any | null>(null);

  // Filtered courses
  const filteredCourses = useMemo(() => {
    if (!courseSearch.trim()) return courses;
    const query = courseSearch.toLowerCase();
    return courses.filter(c => {
      const subjectName = (c.subject?.name || c.name || '').toLowerCase();
      const teacher = c.staff ? `${c.staff.first_name || ''} ${c.staff.last_name || ''}`.toLowerCase() : '';
      return subjectName.includes(query) || teacher.includes(query);
    });
  }, [courses, courseSearch]);

  // Unique terms in grades
  const termsList = useMemo(() => {
    const set = new Set<string>();
    grades.forEach(g => {
      if (g.term) set.add(g.term);
    });
    return Array.from(set);
  }, [grades]);

  // Filtered grades
  const filteredGrades = useMemo(() => {
    if (selectedTerm === 'ALL') return grades;
    return grades.filter(g => g.term === selectedTerm);
  }, [grades, selectedTerm]);

  // Dynamic weighted average matching selected term filter
  const displayedAverage = useMemo(() => {
    if (selectedTerm === 'ALL' || filteredGrades.length === 0) {
      return studentStats.averageGrade;
    }
    const scale = studentStats.averageScale || 20;
    const isMaxPoints = courses.some(c => Number(c.coefficient) > 20) || scale === 10;
    if (isMaxPoints) {
      const totalPts = filteredGrades.reduce((acc, g) => acc + (Number(g.score) || 0), 0);
      const totalMax = filteredGrades.reduce((acc, g) => acc + (Number(g.max_score || g.coefficient) || 100), 0);
      return totalMax > 0 ? Number(((totalPts / totalMax) * 10).toFixed(2)) : 0;
    }
    let weightedSum = 0;
    let totalCoef = 0;
    filteredGrades.forEach(g => {
      const coef = Number(g.coefficient) || 1;
      const max = Number(g.max_score || scale);
      if (max > 0) {
        weightedSum += ((Number(g.score) || 0) / max) * scale * coef;
        totalCoef += coef;
      }
    });
    return totalCoef > 0 ? Number((weightedSum / totalCoef).toFixed(2)) : 0;
  }, [selectedTerm, filteredGrades, studentStats.averageGrade, studentStats.averageScale, courses]);

  // Today's & upcoming schedule computation
  const { scheduleDayLabel, isTodaySchedule, dayScheduleBlocks } = useMemo(() => {
    const todayName = WEEK_DAYS[new Date().getDay()];
    const normalizeDay = (d: string) => (d || '').trim().toLowerCase();
    const todayBlocks = schedule
      .filter(s => normalizeDay(s.day_of_week) === normalizeDay(todayName))
      .sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));

    if (todayBlocks.length > 0) {
      return {
        scheduleDayLabel: `Aujourd'hui · ${todayName}`,
        isTodaySchedule: true,
        dayScheduleBlocks: todayBlocks
      };
    }

    // Otherwise find next scheduled school day
    const todayIdx = SCHOOL_DAYS.findIndex(d => normalizeDay(d) === normalizeDay(todayName));
    for (let offset = 1; offset <= SCHOOL_DAYS.length; offset++) {
      const candidate = SCHOOL_DAYS[((todayIdx >= 0 ? todayIdx : -1) + offset) % SCHOOL_DAYS.length];
      const blocks = schedule
        .filter(s => normalizeDay(s.day_of_week) === normalizeDay(candidate))
        .sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
      if (blocks.length > 0) {
        return {
          scheduleDayLabel: `Prochain jour · ${candidate}`,
          isTodaySchedule: false,
          dayScheduleBlocks: blocks
        };
      }
    }

    return {
      scheduleDayLabel: `Aujourd'hui · ${todayName}`,
      isTodaySchedule: true,
      dayScheduleBlocks: []
    };
  }, [schedule]);

  // Upcoming & active homeworks sorted by due_date
  const upcomingHomeworks = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return [...homeworks]
      .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''))
      .map(hw => {
        const due = (hw.due_date || '').split('T')[0];
        const isToday = due === todayStr;
        const isPast = Boolean(due && due < todayStr);
        return { ...hw, dueDateOnly: due, isToday, isPast };
      });
  }, [homeworks]);

  const activeHomeworkCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return homeworks.filter(hw => !hw.due_date || hw.due_date.split('T')[0] >= todayStr).length;
  }, [homeworks]);

  // Grade badge helper
  const getGradeScoreBadge = (score: number, maxScore: number = 20) => {
    const ratio = maxScore > 0 ? (score / maxScore) * 100 : 0;
    if (ratio >= 80) {
      return {
        bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        dot: 'bg-emerald-500'
      };
    } else if (ratio >= 60) {
      return {
        bg: 'bg-blue-50 text-blue-700 border-blue-200',
        dot: 'bg-blue-500'
      };
    } else if (ratio >= 50) {
      return {
        bg: 'bg-amber-50 text-amber-700 border-amber-200',
        dot: 'bg-amber-500'
      };
    }
    return {
      bg: 'bg-rose-50 text-rose-700 border-rose-200',
      dot: 'bg-rose-500'
    };
  };

  const attTotal = studentStats.attendanceTotal || 0;
  const attPresent = studentStats.attendancePresent || 0;
  const attLate = studentStats.attendanceLate || 0;
  const attAbsent = studentStats.attendanceAbsent || 0;
  const attRate = attTotal > 0 ? studentStats.attendanceRate : 100;

  const isFutureSession = selectedSession?.status === 'FUTURE';
  const isActiveSession = Boolean(!selectedSession || selectedSession?.is_active || selectedSession?.status === 'ACTIVE');
  const sessionDisplayLabel = selectedSession?.label || selectedSession?.name || academicYearLabel || terminology.academicYear;

  return (
    <div id="student-dashboard-grid-root" className="space-y-4 sm:space-y-5 animate-in fade-in duration-300">
      {/* 0. SESSION SWITCHING & FUTURE/ARCHIVED CONTEXT BANNER */}
      {(isSwitchingSession || !isActiveSession) && (
        <div
          className={`rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 border shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
            isFutureSession
              ? 'bg-gradient-to-r from-amber-50/90 via-white to-indigo-50/60 border-amber-200/90'
              : 'bg-gradient-to-r from-slate-50 via-white to-indigo-50/50 border-slate-200/90'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                isSwitchingSession
                  ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                  : isFutureSession
                  ? 'bg-amber-100/80 text-amber-700 border-amber-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {isSwitchingSession ? (
                <RefreshCw size={15} className="animate-spin" />
              ) : (
                <Calendar size={15} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-black text-slate-900">
                  {isSwitchingSession
                    ? `Actualisation de la session ${sessionDisplayLabel}...`
                    : isFutureSession
                    ? `Session à venir (${sessionDisplayLabel})`
                    : `Archive · ${sessionDisplayLabel}`}
                </span>
                {!isSwitchingSession && (
                  <span
                    className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border ${
                      !isEnrolledInSelectedSession
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : isFutureSession
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {!isEnrolledInSelectedSession
                      ? 'Réinscription en attente'
                      : isFutureSession
                      ? 'Pré-inscrit(e)'
                      : 'Session clôturée'}
                  </span>
                )}
              </div>
              {!isSwitchingSession && (
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  {!isEnrolledInSelectedSession
                    ? `Votre dossier n'est pas encore rattaché à une ${classLower} pour ${sessionDisplayLabel}.`
                    : isFutureSession
                    ? `Votre ${classLower} et les frais prévus pour ${sessionDisplayLabel} sont prêts.`
                    : `Consultation en lecture seule de vos archives pour ${sessionDisplayLabel}.`}
                  {previousSessionArrears > 0 && (
                    <span className="ml-1 font-bold text-rose-600">
                      • Solde session en cours : {previousSessionArrears.toLocaleString()} HTG.
                    </span>
                  )}
                </p>
              )}
            </div>
          </div>

          {!isActiveSession && activeSession?.id && onSelectSession && (
            <button
              type="button"
              onClick={() => onSelectSession(activeSession.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-bold shadow-2xs transition-all shrink-0 cursor-pointer"
            >
              <ArrowLeft size={13} />
              <span>Revenir à {activeSession.label || 'la session active'}</span>
            </button>
          )}
        </div>
      )}

      <div className={isSwitchingSession ? 'space-y-4 sm:space-y-5 opacity-60 pointer-events-none transition-opacity duration-200' : 'space-y-4 sm:space-y-5 transition-opacity duration-200'}>
      {/* 1. TOP 4-CARD RESPONSIVE KPI BAR (1 col mobile, 2x2 tablet, 4 cols desktop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Ma Classe / Discipline / Formation */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-2xs border border-slate-200/90 flex flex-col justify-between hover:shadow-sm hover:border-indigo-300 transition-all duration-200 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
              Ma {terminology.class}
            </span>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100/80 shrink-0">
              <GraduationCap size={18} />
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-snug truncate" title={studentStats.className || 'Non assignée'}>
              {studentStats.className || 'Non assignée'}
            </p>
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-500">
                {academicYearLabel || terminology.academicYear}
              </span>
              {courses.length > 0 && (
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100">
                  {courses.length} {shortSubjectsLabel.toLowerCase()}
                </span>
              )}
              {matricule && (
                <span className="text-[10px] font-mono font-semibold text-slate-400">
                  #{matricule}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Moyenne Académique */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-2xs border border-slate-200/90 flex flex-col justify-between hover:shadow-sm hover:border-emerald-300 transition-all duration-200 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
              Moyenne Académique
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100/80 shrink-0">
              <TrendingUp size={18} />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                {studentStats.averageGrade > 0 ? studentStats.averageGrade : '--'}
              </p>
              {studentStats.averageGrade > 0 && (
                <span className="text-xs font-bold text-slate-400">/ {studentStats.averageScale || 20}</span>
              )}
            </div>
            {(() => {
              const scale = studentStats.averageScale || 20;
              const ratio = scale > 0 ? Math.min(1, Math.max(0, studentStats.averageGrade / scale)) : 0;
              const pct = Math.round(ratio * 100);
              return (
                <div className="mt-2 space-y-1.5">
                  {studentStats.averageGrade > 0 && (
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${ratio >= 0.7 ? 'bg-emerald-500' : ratio >= 0.5 ? 'bg-blue-500' : 'bg-amber-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                  <p className="text-[11px] font-semibold flex items-center gap-1.5 text-slate-500">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ratio >= 0.5 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    <span className="truncate">
                      {studentStats.averageGrade <= 0
                        ? 'En attente de notes'
                        : ratio >= 0.7
                        ? 'Excellente progression'
                        : ratio >= 0.5
                        ? 'Résultats satisfaisants'
                        : 'Efforts à poursuivre'}
                    </span>
                  </p>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Card 3: Assiduité & Présences (Données réelles) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-2xs border border-slate-200/90 flex flex-col justify-between hover:shadow-sm hover:border-sky-300 transition-all duration-200 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
              Assiduité &amp; Présence
            </span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-100/80 shrink-0">
              <CalendarCheck size={18} />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                {attTotal > 0 ? `${attRate}%` : '--'}
              </p>
              {attTotal > 0 && (
                <span className="text-[11px] font-bold text-slate-400">
                  ({attPresent + attLate}/{attTotal} séances)
                </span>
              )}
            </div>
            <div className="mt-2 space-y-1.5">
              {attTotal > 0 && (
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${attRate >= 85 ? 'bg-sky-500' : attRate >= 70 ? 'bg-amber-500' : 'bg-rose-500'}`}
                    style={{ width: `${Math.min(100, Math.max(0, attRate))}%` }}
                  />
                </div>
              )}
              <p className="text-[11px] font-semibold flex items-center gap-1.5 text-slate-500">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${attAbsent > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                <span className="truncate">
                  {attTotal === 0
                    ? 'Aucun appel enregistré'
                    : attAbsent === 0 && attLate === 0
                    ? 'Assiduité exemplaire'
                    : `${attAbsent} absence(s) · ${attLate} retard(s)`}
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* Card 4: Situation Économat / Frais */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-2xs border border-slate-200/90 flex flex-col justify-between hover:shadow-sm hover:border-amber-300 transition-all duration-200 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 truncate">
              {terminology.tuition} · Versé
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100/80 shrink-0">
              <Receipt size={18} />
            </div>
          </div>
          <div>
            <p className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight font-mono tabular-nums truncate">
              {studentStats.totalPaid.toLocaleString()} <span className="text-sm font-bold text-amber-600">HTG</span>
            </p>
            {(() => {
              const paidPct = studentStats.totalDue > 0
                ? Math.min(100, Math.max(0, Math.round((studentStats.totalPaid / studentStats.totalDue) * 100)))
                : (studentStats.globalDebt <= 0 ? 100 : 0);
              return (
                <div className="mt-2 space-y-1.5">
                  {studentStats.totalDue > 0 && (
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${studentStats.globalDebt <= 0 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  )}
                  <p className={`text-[11px] font-bold flex items-center gap-1.5 ${
                    !isEnrolledInSelectedSession && studentStats.totalDue === 0
                      ? 'text-slate-500'
                      : studentStats.globalDebt <= 0
                      ? 'text-emerald-600'
                      : 'text-rose-500'
                  }`}>
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      !isEnrolledInSelectedSession && studentStats.totalDue === 0
                        ? 'bg-amber-400'
                        : studentStats.globalDebt <= 0
                        ? 'bg-emerald-500'
                        : 'bg-rose-500'
                    }`} />
                    <span className="truncate">
                      {!isEnrolledInSelectedSession && studentStats.totalDue === 0
                        ? 'Aucun frais exigé sur cette session'
                        : studentStats.globalDebt <= 0
                        ? `Compte ${terminology.tuition.toLowerCase()} en règle`
                        : `Solde restant : ${studentStats.globalDebt.toLocaleString()} HTG`}
                    </span>
                  </p>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* 2. QUICK ACCESS ACTION BAR (Responsive on Mobile, Tablet & Desktop) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
        <Link
          to="/profil"
          className="flex items-center gap-2.5 p-2.5 sm:px-3.5 sm:py-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-indigo-300 hover:bg-indigo-50/40 transition-all shadow-2xs group min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <UserCircle size={17} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">Mon Dossier</p>
            <p className="text-[10px] text-slate-400 truncate">Profil {studentLower}</p>
          </div>
        </Link>

        <Link
          to="/mes-devoirs"
          className="flex items-center justify-between gap-2 p-2.5 sm:px-3.5 sm:py-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-violet-300 hover:bg-violet-50/40 transition-all shadow-2xs group min-w-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <CheckSquare size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">Mes Devoirs</p>
              <p className="text-[10px] text-slate-400 truncate">Travaux à faire</p>
            </div>
          </div>
          {activeHomeworkCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-violet-600 text-white text-[10px] font-black shrink-0 tabular-nums">
              {activeHomeworkCount}
            </span>
          )}
        </Link>

        <Link
          to="/mon-horaire"
          className="flex items-center gap-2.5 p-2.5 sm:px-3.5 sm:py-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-purple-300 hover:bg-purple-50/40 transition-all shadow-2xs group min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Clock size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">Mon Horaire</p>
            <p className="text-[10px] text-slate-400 truncate">{schedule.length > 0 ? `${schedule.length} créneaux` : 'Semaine type'}</p>
          </div>
        </Link>

        <Link
          to="/mes-notes"
          className="flex items-center gap-2.5 p-2.5 sm:px-3.5 sm:py-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-emerald-300 hover:bg-emerald-50/40 transition-all shadow-2xs group min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Award size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">{gradesActionLabel}</p>
            <p className="text-[10px] text-slate-400 truncate">{grades.length} note(s)</p>
          </div>
        </Link>

        <Link
          to="/mon-economat"
          className="col-span-2 sm:col-span-2 lg:col-span-1 flex items-center gap-2.5 p-2.5 sm:px-3.5 sm:py-2.5 rounded-xl bg-white border border-slate-200/80 hover:border-amber-300 hover:bg-amber-50/40 transition-all shadow-2xs group min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <Wallet size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">Mon Économat</p>
            <p className="text-[10px] text-slate-400 truncate">Reçus &amp; portefeuille</p>
          </div>
        </Link>
      </div>

      {/* 3. MAIN 3-SECTION COMPACT & ERGONOMIC GRID: COURS, NOTES, FINANCE */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-4 items-stretch">
        {/* ========================================================================= */}
        {/* SECTION 1: CARTE INTERACTIVE 'COURS / MATIERES / MODULES' */}
        {/* ========================================================================= */}
        <div
          id="student-card-courses"
          className="bg-white rounded-2xl shadow-2xs border border-slate-200/90 overflow-hidden flex flex-col hover:border-indigo-300 transition-all duration-200"
        >
          {/* Compact Header */}
          <div className="py-2.5 px-3.5 sm:py-3 sm:px-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/50 via-white to-slate-50/30 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <BookOpen size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                    Mes {shortSubjectsLabel}
                  </h3>
                  <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0 tabular-nums">
                    {courses.length}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Programme officiel
                </p>
              </div>
            </div>
            <Link
              to="/mes-cours"
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-white hover:bg-indigo-50 border border-slate-200/80 px-2.5 py-1 rounded-lg transition-all shadow-2xs flex items-center gap-0.5 shrink-0"
            >
              <span>Voir tout</span>
              <ChevronRight size={12} />
            </Link>
          </div>

          {/* Search bar inside courses card if > 3 */}
          {courses.length > 3 && (
            <div className="p-2 sm:p-2.5 border-b border-slate-100 bg-slate-50/50">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder={`Rechercher ${subjectLower} ou ${teacherLower}...`}
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-all"
                />
              </div>
            </div>
          )}

          {/* Course List */}
          <div className="p-2.5 sm:p-3 max-h-[310px] overflow-y-auto custom-scrollbar space-y-1.5 flex-1">
            {filteredCourses.length === 0 ? (
              <div className="text-center py-7 px-3 space-y-1">
                <BookOpen size={26} className="mx-auto text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-bold text-slate-700">Aucun résultat ({subjectLower})</p>
                <p className="text-[11px] text-slate-400">
                  {courseSearch ? 'Aucun élément correspondant.' : `Aucun cours assigné pour cette ${classLower}.`}
                </p>
              </div>
            ) : (
              filteredCourses.map((c) => {
                const subjectName = c.subject?.name || c.name || terminology.subject;
                const coeff = c.coefficient || c.subject?.coefficient || 1;
                const teacherName = c.staff
                  ? formatFullName(`${c.staff.first_name || ''} ${c.staff.last_name || ''}`)
                  : null;

                return (
                  <div
                    key={c.id || subjectName}
                    onClick={() => setSelectedCourseDetail(c)}
                    className="p-2.5 sm:px-3 rounded-xl bg-slate-50/70 hover:bg-indigo-50/50 border border-slate-200/70 hover:border-indigo-200 transition-all duration-150 cursor-pointer group flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 text-xs sm:text-[13px] group-hover:text-indigo-700 transition-colors truncate">
                        {subjectName}
                      </p>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                        <User size={11} className="text-slate-400 shrink-0" />
                        <span className={`truncate ${teacherName ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>
                          {teacherName || `${terminology.teacher} à confirmer`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-lg text-[10px] tabular-nums">
                        {coeff > 20 ? `/${coeff}` : `${terminology.creditsOrCoef} ${coeff}`}
                      </span>
                      <ArrowUpRight size={14} className="text-slate-300 group-hover:text-indigo-600 transition-colors" />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Card Actions */}
          <div className="py-2 px-3.5 sm:py-2.5 sm:px-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
            <Link
              to="/mon-horaire"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-indigo-600 transition-colors"
            >
              <Clock size={12} className="text-slate-400" />
              <span>Emploi du temps</span>
            </Link>
            <button
              type="button"
              onClick={() => navigate('/mes-cours')}
              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-lg text-xs font-bold shadow-2xs transition-all cursor-pointer"
            >
              Accéder aux cours
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* SECTION 2: CARTE INTERACTIVE 'NOTES' */}
        {/* ========================================================================= */}
        <div
          id="student-card-grades"
          className="bg-white rounded-2xl shadow-2xs border border-slate-200/90 overflow-hidden flex flex-col hover:border-emerald-300 transition-all duration-200"
        >
          {/* Compact Header */}
          <div className="py-2.5 px-3.5 sm:py-3 sm:px-4 border-b border-slate-100 bg-gradient-to-r from-emerald-50/50 via-white to-slate-50/30 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <TrendingUp size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                    Mes Notes
                  </h3>
                  {displayedAverage > 0 && (
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 shrink-0 tabular-nums">
                      Moy: {displayedAverage} / {studentStats.averageScale || 20}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Évaluations &amp; relevés
                </p>
              </div>
            </div>
            <Link
              to="/mes-notes"
              className="text-[11px] font-bold text-emerald-600 hover:text-emerald-800 bg-white hover:bg-emerald-50 border border-slate-200/80 px-2.5 py-1 rounded-lg transition-all shadow-2xs flex items-center gap-0.5 shrink-0"
            >
              <span>{gradesActionLabel}</span>
              <ChevronRight size={12} />
            </Link>
          </div>

          {/* Period filter buttons if multiple terms exist */}
          {termsList.length > 1 && (
            <div className="px-3 py-1.5 border-b border-slate-100 bg-slate-50/50 flex items-center gap-1 overflow-x-auto custom-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedTerm('ALL')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedTerm === 'ALL'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200/70'
                }`}
              >
                Toutes
              </button>
              {termsList.map(term => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setSelectedTerm(term)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    selectedTerm === term
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200/70'
                  }`}
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {/* Grades List */}
          <div className="p-2.5 sm:p-3 max-h-[310px] overflow-y-auto custom-scrollbar space-y-1.5 flex-1">
            {filteredGrades.length === 0 ? (
              <div className="text-center py-7 px-3 space-y-1">
                <Award size={26} className="mx-auto text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-bold text-slate-700">Aucune note enregistrée</p>
                <p className="text-[11px] text-slate-400">
                  Les résultats d'évaluations apparaîtront ici dès leur validation.
                </p>
              </div>
            ) : (
              filteredGrades.map((g, idx) => {
                const subjectTitle = g.subject?.name || terminology.subject;
                const score = Number(g.score);
                const maxScore = Number(g.max_score || g.base || studentStats.averageScale || 20);
                const badge = getGradeScoreBadge(score, maxScore);

                return (
                  <div
                    key={g.id || idx}
                    className="p-2.5 rounded-xl bg-slate-50/60 hover:bg-emerald-50/40 border border-slate-200/70 hover:border-emerald-200 transition-all duration-150 flex items-center justify-between gap-2 shadow-2xs group"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs group-hover:text-emerald-700 transition-colors truncate">
                          {subjectTitle}
                        </span>
                        {g.term && (
                          <span className="text-[9.5px] font-semibold text-slate-400 px-1.5 py-0.2 rounded bg-white border border-slate-200">
                            {g.term}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                        {g.evaluation_title || 'Évaluation périodique'}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-black border tabular-nums ${badge.bg}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                        {score} / {maxScore}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Card Actions */}
          <div className="py-2 px-3.5 sm:py-2.5 sm:px-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-400">
              {filteredGrades.length} note(s)
            </span>
            <button
              type="button"
              onClick={() => navigate('/mes-notes')}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-bold shadow-2xs transition-all cursor-pointer"
            >
              Relevé complet
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* SECTION 3: CARTE INTERACTIVE 'FINANCE' */}
        {/* ========================================================================= */}
        <div
          id="student-card-finance"
          className="bg-white rounded-2xl shadow-2xs border border-slate-200/90 overflow-hidden flex flex-col hover:border-amber-300 transition-all duration-200 md:col-span-2 xl:col-span-1"
        >
          {/* Compact Header */}
          <div className="py-2.5 px-3.5 sm:py-3 sm:px-4 border-b border-slate-100 bg-gradient-to-r from-amber-50/50 via-white to-slate-50/30 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                <Wallet size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                    Finance &amp; Économat
                  </h3>
                  <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded-md border shrink-0 ${
                    !isEnrolledInSelectedSession && studentStats.totalDue === 0
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : studentStats.globalDebt <= 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}>
                    {!isEnrolledInSelectedSession && studentStats.totalDue === 0
                      ? 'Non inscrit(e)'
                      : studentStats.globalDebt <= 0
                      ? 'À jour'
                      : 'Solde restant'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Contributions &amp; portefeuille
                </p>
              </div>
            </div>
            <Link
              to="/mon-economat"
              className="text-[11px] font-bold text-amber-700 hover:text-amber-900 bg-white hover:bg-amber-50 border border-slate-200/80 px-2.5 py-1 rounded-lg transition-all shadow-2xs flex items-center gap-0.5 shrink-0"
            >
              <span>Reçus</span>
              <ChevronRight size={12} />
            </Link>
          </div>

          {/* Body: Compact Financial Breakdown & Wallet */}
          <div className="p-2.5 sm:p-3 max-h-[310px] overflow-y-auto custom-scrollbar space-y-2 flex-1">
            {/* Sleek Debt Banner */}
            <div className="p-2.5 sm:p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between gap-2 shadow-xs">
              <div>
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block">
                  Solde à Régler
                </span>
                <span className="text-base sm:text-lg font-black font-mono tabular-nums">
                  {studentStats.globalDebt <= 0 ? '0 HTG' : `${studentStats.globalDebt.toLocaleString()} HTG`}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[9.5px] font-bold text-emerald-400 uppercase tracking-wider block">
                  Total Versé
                </span>
                <span className="text-xs sm:text-sm font-bold text-emerald-300 font-mono tabular-nums">
                  +{studentStats.totalPaid.toLocaleString()} G
                </span>
              </div>
            </div>

            {studentStats.discountAmount > 0 && (
              <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-between text-[11px] text-emerald-800">
                <span className="font-semibold flex items-center gap-1">
                  <Sparkles size={12} className="text-emerald-600 shrink-0" />
                  Réduction / Bourse appliquée
                </span>
                <span className="font-black font-mono">-{studentStats.discountAmount.toLocaleString()} HTG</span>
              </div>
            )}

            {/* Category breakdown rows */}
            <div className="space-y-1.5">
              {!isEnrolledInSelectedSession && studentStats.totalDue === 0 ? (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-800 leading-relaxed">
                  Aucun frais généré pour <strong>{sessionDisplayLabel}</strong> tant que votre inscription dans cette session n'est pas finalisée.
                </div>
              ) : (
                <>
              {/* Inscription / Admission */}
              <div className="p-2 px-2.5 rounded-xl bg-slate-50/70 border border-slate-200/60 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-800 block text-[11px]">
                    {isUniversity ? "Frais d'Admission" : "Frais d'Inscription"}
                  </span>
                  <span className="text-[9.5px] text-slate-400">Exigible: {studentStats.admissionExpected?.toLocaleString()} HTG</span>
                </div>
                <div className="text-right">
                  <span className={`font-black text-[11px] ${studentStats.admissionBalance <= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                    {studentStats.admissionBalance <= 0 ? 'Réglé' : `Reste ${studentStats.admissionBalance?.toLocaleString()} G`}
                  </span>
                </div>
              </div>

              {/* Scolarité / Frais Académiques / Frais de Formation */}
              <div className="p-2 px-2.5 rounded-xl bg-slate-50/70 border border-slate-200/60 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-800 block text-[11px]">{terminology.tuition}</span>
                  <span className="text-[9.5px] text-slate-400">Exigible: {studentStats.tuitionExpected?.toLocaleString()} HTG</span>
                </div>
                <div className="text-right">
                  <span className={`font-black text-[11px] ${studentStats.tuitionBalance <= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                    {studentStats.tuitionBalance <= 0 ? 'Réglé' : `Reste ${studentStats.tuitionBalance?.toLocaleString()} G`}
                  </span>
                </div>
              </div>
                </>
              )}

              {/* Frais Divers Obligatoires */}
              {((studentStats.miscExpected || 0) > 0 || (studentStats.miscPaid || 0) > 0) && (
                <div className="p-2 px-2.5 rounded-xl bg-slate-50/70 border border-slate-200/60 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-slate-800 block text-[11px]">Frais Divers</span>
                    <span className="text-[9.5px] text-slate-400">Exigible: {(studentStats.miscExpected || 0).toLocaleString()} HTG</span>
                  </div>
                  <div className="text-right">
                    <span className={`font-black text-[11px] ${(studentStats.miscBalance || 0) <= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                      {(studentStats.miscBalance || 0) <= 0 ? 'Réglé' : `Reste ${(studentStats.miscBalance || 0).toLocaleString()} G`}
                    </span>
                  </div>
                </div>
              )}

              {/* Campagnes et Activités Ad-Hoc */}
              {((studentStats.campaignsExpected || 0) > 0 || (studentStats.campaignsPaid || 0) > 0) && (
                <div className="p-2 px-2.5 rounded-xl bg-slate-50/70 border border-slate-200/60 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-slate-800 block text-[11px]">Campagnes &amp; Activités</span>
                    <span className="text-[9.5px] text-slate-400">Exigible: {(studentStats.campaignsExpected || 0).toLocaleString()} HTG</span>
                  </div>
                  <div className="text-right">
                    <span className={`font-black text-[11px] ${(studentStats.campaignsBalance || 0) <= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                      {(studentStats.campaignsBalance || 0) <= 0 ? 'Réglé' : `Reste ${(studentStats.campaignsBalance || 0).toLocaleString()} G`}
                    </span>
                  </div>
                </div>
              )}

              {/* Portefeuille Numérique / Renflouement Express */}
              <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-50/90 to-teal-50/70 border border-emerald-200/90 flex flex-col gap-2 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Wallet size={14} className="text-emerald-700 shrink-0" />
                    <span className="font-bold text-[11px] text-slate-800">Portefeuille Numérique</span>
                  </div>
                  <div className="text-right font-mono">
                    <span className="text-xs font-black text-emerald-800">
                      {(studentStats.wallet_balance_htg || 0).toLocaleString()} HTG
                    </span>
                    {(studentStats.wallet_balance_usd || 0) > 0 && (
                      <span className="block text-[10px] font-bold text-emerald-700">
                        ${studentStats.wallet_balance_usd.toLocaleString()} USD
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenWalletTopUp}
                  className="w-full py-1.5 px-2 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 active:scale-95 text-white rounded-lg text-[11px] font-black shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  title={`Renflouer le portefeuille de l'${studentLower} en ligne via MonCash / Tranzak`}
                >
                  <Smartphone size={13} />
                  <span>Renflouer mon Portefeuille</span>
                </button>
              </div>
            </div>
          </div>

          {/* Footer Card Actions */}
          <div className="py-2 px-3.5 sm:py-2.5 sm:px-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-400">
              Situation financière
            </span>
            <button
              type="button"
              onClick={() => navigate('/mon-economat')}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white rounded-lg text-xs font-bold shadow-2xs transition-all cursor-pointer"
            >
              Gérer mes reçus
            </button>
          </div>
        </div>
      </div>

      {/* 4. DAILY STUDENT WORKSPACE: TODAY'S SCHEDULE & UPCOMING HOMEWORK */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4 items-stretch">
        {/* Card A: Emploi du Temps du Jour */}
        <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/90 overflow-hidden flex flex-col hover:border-purple-300 transition-all duration-200">
          <div className="py-2.5 px-3.5 sm:py-3 sm:px-4 border-b border-slate-100 bg-gradient-to-r from-purple-50/50 via-white to-slate-50/30 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <Clock size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                    Emploi du Temps
                  </h3>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border shrink-0 ${
                    isTodaySchedule
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    {scheduleDayLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Séances planifiées pour votre {classLower}
                </p>
              </div>
            </div>
            <Link
              to="/mon-horaire"
              className="text-[11px] font-bold text-purple-600 hover:text-purple-800 bg-white hover:bg-purple-50 border border-slate-200/80 px-2.5 py-1 rounded-lg transition-all shadow-2xs flex items-center gap-0.5 shrink-0"
            >
              <span>Semaine</span>
              <ChevronRight size={12} />
            </Link>
          </div>

          <div className="p-2.5 sm:p-3 max-h-[240px] overflow-y-auto custom-scrollbar space-y-1.5 flex-1">
            {dayScheduleBlocks.length === 0 ? (
              <div className="text-center py-6 px-3 space-y-1">
                <Calendar size={24} className="mx-auto text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-bold text-slate-700">Aucune séance programmée</p>
                <p className="text-[11px] text-slate-400">
                  Consultez l'horaire hebdomadaire pour voir les créneaux de votre {classLower}.
                </p>
              </div>
            ) : (
              dayScheduleBlocks.map((block: any, idx: number) => {
                const subjName = block.subject?.name || block.subject_name || terminology.subject;
                const teacher = block.staff
                  ? formatFullName(`${block.staff.first_name || ''} ${block.staff.last_name || ''}`)
                  : null;
                return (
                  <div
                    key={block.id || idx}
                    className="p-2.5 rounded-xl bg-purple-50/40 border border-purple-100/90 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="px-2 py-1 rounded-lg bg-white border border-purple-200/80 text-[10.5px] font-black text-purple-700 font-mono shrink-0 tabular-nums">
                        {(block.start_time || '').substring(0, 5)}–{(block.end_time || '').substring(0, 5)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{subjName}</p>
                        <p className="text-[10.5px] text-slate-500 truncate">
                          {teacher || `${terminology.teacher} à confirmer`}
                        </p>
                      </div>
                    </div>
                    <CheckCircle2 size={14} className="text-purple-400 shrink-0" />
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Card B: Mes Devoirs & Échéances */}
        <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/90 overflow-hidden flex flex-col hover:border-violet-300 transition-all duration-200">
          <div className="py-2.5 px-3.5 sm:py-3 sm:px-4 border-b border-slate-100 bg-gradient-to-r from-violet-50/50 via-white to-slate-50/30 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <CheckSquare size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                    Devoirs &amp; Travaux
                  </h3>
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 shrink-0 tabular-nums">
                    {upcomingHomeworks.length}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Échéances et consignes de vos {terminology.teachers.toLowerCase()}
                </p>
              </div>
            </div>
            <Link
              to="/mes-devoirs"
              className="text-[11px] font-bold text-violet-600 hover:text-violet-800 bg-white hover:bg-violet-50 border border-slate-200/80 px-2.5 py-1 rounded-lg transition-all shadow-2xs flex items-center gap-0.5 shrink-0"
            >
              <span>Ouvrir</span>
              <ChevronRight size={12} />
            </Link>
          </div>

          <div className="p-2.5 sm:p-3 max-h-[240px] overflow-y-auto custom-scrollbar space-y-1.5 flex-1">
            {upcomingHomeworks.length === 0 ? (
              <div className="text-center py-6 px-3 space-y-1">
                <CheckSquare size={24} className="mx-auto text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-bold text-slate-700">Aucun devoir en attente</p>
                <p className="text-[11px] text-slate-400">
                  Les nouveaux travaux assignés par vos {terminology.teachers.toLowerCase()} apparaîtront ici.
                </p>
              </div>
            ) : (
              upcomingHomeworks.slice(0, 6).map((hw: any) => {
                const subjectObj = Array.isArray(hw.subject) ? hw.subject[0] : hw.subject;
                const dueFormatted = hw.dueDateOnly
                  ? new Date(`${hw.dueDateOnly}T00:00:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
                  : '--';
                return (
                  <Link
                    key={hw.id}
                    to="/mes-devoirs"
                    className="p-2.5 rounded-xl bg-slate-50/70 hover:bg-violet-50/50 border border-slate-200/70 hover:border-violet-200 transition-all flex items-center justify-between gap-2.5 group"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 group-hover:text-violet-700 truncate">
                        {hw.title}
                      </p>
                      <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                        {subjectObj?.name || terminology.subject}
                        {hw.due_time ? ` · avant ${String(hw.due_time).substring(0, 5)}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-black border shrink-0 whitespace-nowrap ${
                        hw.isToday
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : hw.isPast
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-violet-50 text-violet-700 border-violet-200'
                      }`}
                    >
                      {hw.isToday ? "Aujourd'hui" : dueFormatted}
                    </span>
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Course Detail Modal (Responsive on mobile/tablet/desktop) */}
      {selectedCourseDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200 border border-slate-200">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between bg-indigo-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 bg-indigo-600 text-white rounded-2xl shrink-0">
                  <BookOpen size={20} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-base font-black text-slate-900 truncate">
                    {selectedCourseDetail.subject?.name || selectedCourseDetail.name}
                  </h4>
                  <p className="text-xs text-slate-500 font-medium truncate">
                    Fiche descriptive ({terminology.subject})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCourseDetail(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-white rounded-xl transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {Number(selectedCourseDetail.coefficient || 1) > 20 ? 'Barème Officiel' : terminology.creditsOrCoef}
                  </span>
                  <span className="text-sm font-black text-slate-800">
                    {Number(selectedCourseDetail.coefficient || 1) > 20
                      ? `Sur ${selectedCourseDetail.coefficient} pts`
                      : `${terminology.creditsOrCoef} ${selectedCourseDetail.coefficient || 1}`}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {terminology.academicYear}
                  </span>
                  <span className="text-sm font-bold text-slate-800">
                    {academicYearLabel || 'Session active'}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  {terminology.teacher} Référent
                </span>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0">
                    <User size={14} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {selectedCourseDetail.staff
                        ? formatFullName(`${selectedCourseDetail.staff.first_name || ''} ${selectedCourseDetail.staff.last_name || ''}`)
                        : `${terminology.teacher} non assigné`}
                    </p>
                    <p className="text-[10px] text-slate-400">Corps professoral actif</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCourseDetail(null);
                    navigate('/mon-horaire');
                  }}
                  className="px-4 py-2.5 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all text-center"
                >
                  Voir l'horaire
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCourseDetail(null);
                    navigate('/mes-cours');
                  }}
                  className="px-4 py-2.5 sm:py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all text-center"
                >
                  Ouvrir l'Espace Cours
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
