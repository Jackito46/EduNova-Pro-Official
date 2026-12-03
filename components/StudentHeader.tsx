import React, { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { UserProfile, SchoolType } from '../types';
import { useStudent } from '../hooks/useStudent';
import { useSchool } from '../contexts/SchoolContext';
import { formatStudentName, formatFullName } from '../utils/formatters';
import { AcademicSessionPill } from './AcademicSessionPill';
import {
  LayoutDashboard,
  BookOpen,
  CheckSquare,
  TrendingUp,
  Receipt,
  Clock,
  GraduationCap,
  Sparkles
} from 'lucide-react';

interface StudentHeaderProps {
  user: UserProfile;
}

export const StudentHeader: React.FC<StudentHeaderProps> = ({ user }) => {
  const location = useLocation();
  const {
    terminology,
    school,
    academicYears,
    selectedAcademicYearId,
    setSelectedAcademicYearId
  } = useSchool();
  const { studentData, activeYear } = useStudent(user);

  const schoolType = (school?.school_type as SchoolType) || SchoolType.CLASSIC;
  const shortSubjectsLabel =
    schoolType === SchoolType.UNIVERSITY
      ? 'Mes Cours (UE)'
      : schoolType === SchoolType.PROFESSIONAL
      ? 'Mes Modules'
      : 'Mes Matières';

  // Filter & sort sessions cleanly for students: Active -> Future -> Enrolled/other
  const studentSessions = useMemo(() => {
    const relevant = academicYears.filter(
      y => y.is_active || y.status === 'ACTIVE' || y.status === 'FUTURE' || y.id === selectedAcademicYearId
    );
    const list = relevant.length > 0 ? relevant : academicYears;
    return [...list].sort((a, b) => {
      const rank = (s: any) => (s.is_active || s.status === 'ACTIVE' ? 0 : s.status === 'FUTURE' ? 1 : 2);
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return String(b.label || '').localeCompare(String(a.label || ''));
    });
  }, [academicYears, selectedAcademicYearId]);

  // Dynamic formatting of the student's full name
  const formattedName = useMemo(() => {
    const lastName = studentData?.last_name || (user as any).last_name || '';
    const firstName = studentData?.first_name || (user as any).first_name || '';

    if (lastName || firstName) {
      return formatStudentName(lastName, firstName);
    }
    if (user.full_name) {
      const parts = user.full_name.trim().split(/\s+/);
      if (parts.length > 1) {
        return formatStudentName(parts[0], parts.slice(1).join(' '));
      }
      return {
        lastName: user.full_name.toUpperCase(),
        firstName: '',
        fullName: formatFullName(user.full_name)
      };
    }
    return { lastName: terminology.student.toUpperCase(), firstName: '', fullName: terminology.student };
  }, [studentData, user, terminology.student]);

  const initials = useMemo(() => {
    const fn = formattedName.firstName?.charAt(0) || '';
    const ln = formattedName.lastName?.charAt(0) || '';
    return (ln + fn).toUpperCase() || terminology.student.charAt(0).toUpperCase() || 'E';
  }, [formattedName, terminology.student]);

  const className =
    studentData?.isEnrolledInTargetYear === false
      ? 'Réinscription en attente'
      : studentData?.class?.name || `${terminology.class} non assignée`;
  const matricule = studentData?.reference_number || studentData?.id?.substring(0, 8) || '';

  const navItems = [
    { name: 'Tableau de bord', path: '/', icon: LayoutDashboard },
    { name: shortSubjectsLabel, path: '/mes-cours', icon: BookOpen },
    { name: 'Mes Devoirs', path: '/mes-devoirs', icon: CheckSquare },
    { name: 'Mes Notes', path: '/mes-notes', icon: TrendingUp },
    { name: 'Mon Économat', path: '/mon-economat', icon: Receipt },
    { name: 'Mon Horaire', path: '/mon-horaire', icon: Clock },
  ];

  return (
    <header
      id="student-persistent-header"
      className="sticky top-0 z-30 -mt-1 sm:-mt-2 mb-3.5 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-2xs px-3 py-2.5 sm:px-4 transition-all"
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3">
        {/* Student Identity Display */}
        <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap">
          <Link
            to="/profil"
            title={`Consulter mon dossier ${terminology.student.toLowerCase()}`}
            className="flex items-center gap-2.5 min-w-0 group hover:opacity-95 transition-opacity"
          >
            <div className="relative shrink-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-700 to-blue-600 text-white font-black text-xs sm:text-sm flex items-center justify-center shadow-2xs border border-indigo-200 group-hover:scale-105 transition-transform">
                {initials}
              </div>
              <span
                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 border-2 border-white rounded-full"
                title={`Session ${terminology.student.toLowerCase()} active`}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                  <Sparkles size={9} className="text-indigo-500" />
                  Espace {terminology.student}
                </span>
                <span className="inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/70">
                  <GraduationCap size={10} className="text-slate-500 shrink-0" />
                  <span>{className}</span>
                </span>
                {matricule && (
                  <span className="hidden sm:inline-block text-[9.5px] font-mono text-slate-400">
                    Matricule: {matricule}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-1.5 mt-0.5">
                <h2
                  id="student-header-fullname"
                  className="text-xs sm:text-sm lg:text-base font-black text-slate-900 tracking-tight truncate max-w-[210px] sm:max-w-[340px] xl:max-w-none"
                  title={formattedName.fullName}
                >
                  {formattedName.fullName}
                </h2>
              </div>
            </div>
          </Link>

          {studentSessions.length > 0 && (
            <div className="xl:hidden shrink-0">
              <AcademicSessionPill
                academicYears={studentSessions}
                selectedYearId={selectedAcademicYearId || activeYear?.id || ''}
                onSelectYear={setSelectedAcademicYearId}
                size="xs"
                colorScheme="indigo"
              />
            </div>
          )}
        </div>

        {/* Navigation Tabs - Responsive horizontal scroll on mobile/tablet, crisp row on desktop */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto custom-scrollbar py-0.5 -mx-1 px-1">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                id={`student-nav-${item.path.replace('/', '') || 'dashboard'}`}
                to={item.path}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/70'
                }`}
              >
                <Icon size={13} className={isActive ? 'text-white' : 'text-slate-400'} />
                <span>{item.name}</span>
              </Link>
            );
          })}

          {studentSessions.length > 0 && (
            <div className="hidden xl:inline-flex shrink-0 ml-0.5">
              <AcademicSessionPill
                academicYears={studentSessions}
                selectedYearId={selectedAcademicYearId || activeYear?.id || ''}
                onSelectYear={setSelectedAcademicYearId}
                size="xs"
                colorScheme="indigo"
              />
            </div>
          )}
        </div>
      </div>
    </header>
  );
};


