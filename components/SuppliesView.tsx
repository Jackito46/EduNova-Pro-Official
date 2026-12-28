import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Search, Plus, RefreshCw, Trash2, Calendar,
  ChevronDown, X, Package, DollarSign,
  UserCheck, CheckCircle2, CheckCircle,
  Loader2, AlertCircle, TrendingUp, History, 
  Printer, ArrowRight, ShieldCheck, BadgeCheck,
  ChevronRight, Clock, Receipt, Calculator, ShoppingBag, Tag,
  Settings, Edit2, Archive, ListFilter,
  Save, Sparkles, Filter, ArrowLeft, CreditCard,
  Truck, FileText, Building2, Layers, Zap, Wrench, Lock, LayoutGrid,
  SlidersHorizontal, BarChart3, Sliders, ArrowUpDown, ClipboardCheck,
  BookOpen, Shirt, PenTool, FlaskConical, Laptop, Armchair, Trophy,
  FileSpreadsheet, Eye, Minus, Globe, Coins, GraduationCap, AlertTriangle, Info, AlertOctagon,
  ArrowUpRight, ArrowDownLeft, TrendingDown
} from 'lucide-react';
import { toast } from 'sonner';
import { useSchool } from '../contexts/SchoolContext';
import { supabase } from '../supabase';
import { UserProfile, UserRole } from '../types';
import Modal from './Modal';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import SuppliesPOS from './SuppliesPOS';
import { ModernSaleReceiptModal } from './ModernSaleReceiptModal';
import { InventoryAdjustmentModal } from './InventoryAdjustmentModal';
import { PrintableInventoryModal } from './PrintableInventoryModal';
import { UnitHarmonizationModal } from './UnitHarmonizationModal';
import { 
  resolveItemUnit, 
  detectItemUnit,
  formatQuantityWithUnit, 
  extractCleanDiscipline, 
  encodeDisciplineWithUnit, 
  STANDARD_SUPPLY_UNITS 
} from '../utils/supplyUnits';
import { resolveEffectiveCampusId, shouldIncludeUntaggedCampusRows } from '../utils/campusScope';
import { AuditLogger } from '../utils/auditLogger';
import { formatStudentName } from '../utils/formatters';
import { AcademicSessionPill } from './AcademicSessionPill';
import { SelectPill, SelectOption } from './SelectPill';
import { DatePickerPill } from './DatePickerPill';
import { TablePagination } from './TablePagination';
import { getAcademicYearScope, emitFinanceDataUpdated } from '../utils/academicYearScope';

interface CatalogItem {
  id: string;
  label: string;
  unit_price: number;
  category: string;
  academic_year_id?: string;
  currency?: string;
  planned_exchange_rate?: number;
  stock_quantity?: number;
  low_stock_threshold?: number;
  discipline_name?: string | null;
  unit_measure?: string;
}

interface SupplyRecord {
  id: string;
  student_id: string;
  academic_year_id: string;
  catalog_item_id?: string;
  description: string;
  quantity?: number;
  total_amount: number;
  paid_amount?: number;
  transaction_id?: string;
  created_at?: string;
  student?: {
    first_name: string;
    last_name: string;
    class?: { name: string }
  };
  payments?: any[];
}

const CATEGORIES = [
  'Uniforme', 
  'Manuel', 
  'Fourniture', 
  'Service', 
  'Laboratoire & Sciences', 
  'Informatique & Tech', 
  'Mobilier & Entretien', 
  'Sport & Loisirs', 
  'Papeterie'
];

const SuppliesView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { school, terminology, currentCampusId, campuses, activeAcademicYear, selectedAcademicYear } = useSchool();
  const siegeCampus = campuses?.find(
    (c) =>
      c.name.toLowerCase().includes("siège") ||
      c.name.toLowerCase().includes("siege")
  );
  const siegeCampusId = siegeCampus ? siegeCampus.id : null;
  const isSiegeActive = !user.campus_id && (!currentCampusId || currentCampusId === siegeCampusId);
  const isSingleCampus = (campuses?.length || 0) <= 1;
  const activeCampusName = campuses?.find((c) => c.id === currentCampusId)?.name;
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'sales' | 'catalog' | 'pos' | 'inventory'>('sales');
  const [purchaseHistory, setPurchaseHistory] = useState<any[]>([]);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [purchaseMode, setPurchaseMode] = useState<'single' | 'batch'>('single');
  const [batchSupplier, setBatchSupplier] = useState<string>('');
  const [batchDate, setBatchDate] = useState<string>(
    new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
  );
  const [batchItems, setBatchItems] = useState<Array<{ item_id: string; quantity: string; unit_cost: string }>>([
    { item_id: '', quantity: '10', unit_cost: '' }
  ]);
  const [supplierHistoryFilter, setSupplierHistoryFilter] = useState<string>('Tous');
  const [purchaseFormData, setPurchaseFormData] = useState({
    item_id: '',
    quantity: '',
    unit_cost: '',
    supplier: '',
    date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
  });
  const [records, setRecords] = useState<SupplyRecord[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [isMigrating, setIsMigrating] = useState(false);
  const [showMigrateModal, setShowMigrateModal] = useState(false);
  const [migrateSourceId, setMigrateSourceId] = useState<string>('');
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [catalogSearchTerm, setCatalogSearchTerm] = useState('');
  const [dateFilterFrom, setDateFilterFrom] = useState('');
  const [dateFilterTo, setDateFilterTo] = useState('');
  const [activeCatalogCat, setActiveCatalogCat] = useState('Tous');
  const [selectedDisciplineFilter, setSelectedDisciplineFilter] = useState('Tous');
  const [salesStats, setSalesStats] = useState({ currentYear: 0, allTime: 0, receivedHTG: 0, receivedUSD: 0, receivedTotal: 0 });
  const [inventoryFilter, setInventoryFilter] = useState<'all' | 'low' | 'out' | 'ok'>('all');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState('Tous');
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventorySubTab, setInventorySubTab] = useState<'stock' | 'purchases' | 'deliveries' | 'combined'>('stock');
  const [inventoryViewMode, setInventoryViewMode] = useState<'table' | 'grid'>('table');
  const [inventoryPage, setInventoryPage] = useState(1);
  const [inventoryPerPage, setInventoryPerPage] = useState(25);

  useEffect(() => {
    setInventoryPage(1);
  }, [inventoryFilter, inventoryCategoryFilter, inventorySearch, inventoryPerPage]);
  const [adjustingStockItem, setAdjustingStockItem] = useState<CatalogItem | null>(null);
  const [showInventorySheetModal, setShowInventorySheetModal] = useState<boolean>(false);
  const [showSupplyMenu, setShowSupplyMenu] = useState<boolean>(false);
  const [showUnitHarmonizerModal, setShowUnitHarmonizerModal] = useState<boolean>(false);
  const [quickUnitItem, setQuickUnitItem] = useState<CatalogItem | null>(null);
  const [quickUnitValue, setQuickUnitValue] = useState<string>('Pièce');
  const [editingPriceItem, setEditingPriceItem] = useState<{ id: string; label: string; current_price: number; new_price: string } | null>(null);
  const [updateCatalogPriceInPurchase, setUpdateCatalogPriceInPurchase] = useState<boolean>(false);
  const [newSellingPriceInPurchase, setNewSellingPriceInPurchase] = useState<string>('');
  const [updateThresholdInPurchase, setUpdateThresholdInPurchase] = useState<boolean>(false);
  const [newThresholdInPurchase, setNewThresholdInPurchase] = useState<string>('');
  const [selectedItemAuditLogs, setSelectedItemAuditLogs] = useState<any[]>([]);
  const [loadingItemLogs, setLoadingItemLogs] = useState<boolean>(false);

  // Charger les logs d'audit pour l'article sélectionné dans le formulaire de réapprovisionnement
  useEffect(() => {
    if (!showPurchaseModal || !purchaseFormData.item_id) {
      setSelectedItemAuditLogs([]);
      return;
    }

    let isMounted = true;
    const fetchItemAuditLogs = async () => {
      setLoadingItemLogs(true);
      try {
        const { data, error } = await supabase
          .from('audit_logs')
          .select('*')
          .eq('entity_id', purchaseFormData.item_id)
          .order('created_at', { ascending: false })
          .limit(10);
        if (!error && data && isMounted) {
          setSelectedItemAuditLogs(data);
        }
      } catch (err) {
        console.warn('Erreur chargement audit_logs pour article:', err);
      } finally {
        if (isMounted) setLoadingItemLogs(false);
      }
    };

    fetchItemAuditLogs();
    return () => { isMounted = false; };
  }, [showPurchaseModal, purchaseFormData.item_id]);

  const canEditPrices = useMemo(() => {
    if (user?.is_super_admin) return true;
    const role = (user.role || '').toUpperCase();
    return ['SUPER_ADMIN', 'ADMIN', 'ADMINISTRATEUR', 'SCHOOL_ADMIN', 'DIRECTOR', 'DIRECTEUR', 'ACCOUNTANT', 'ECONOME', 'FINANCE', 'GESTIONNAIRE', 'COMPTABLE'].includes(role);
  }, [user.role, user?.is_super_admin]);
  const [catalogViewMode, setCatalogViewMode] = useState<'table' | 'grid'>('table');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  
  const [schoolDetails, setSchoolDetails] = useState<any>(null);
  const [cashierName, setCashierName] = useState<string>('');

  // Modales
  const [showModal, setShowModal] = useState(false);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState<SupplyRecord | null>(null);
  const [printJob, setPrintJob] = useState<any | null>(null);
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMigratingUnits, setIsMigratingUnits] = useState(false);
  const [modalClassId, setModalClassId] = useState('');
  const [availableStudents, setAvailableStudents] = useState<any[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [existingSupply, setExistingSupply] = useState<any | null>(null);
  
  // Form Vente
  const [formData, setFormData] = useState({
    catalog_item_id: '',
    description: '',
    total_amount: '',
    payment_amount: '',
    payment_date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0],
    paid_amount_existing: 0
  });

  // Form Catalogue
  const [catalogFormData, setCatalogFormData] = useState({
    id: '',
    label: '',
    unit_price: '',
    category: 'Fourniture',
    currency: 'HTG',
    planned_exchange_rate: '132.50',
    stock_quantity: '',
    low_stock_threshold: '5',
    discipline_name: '',
    unit_measure: 'Pièce'
  });

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteType, setDeleteType] = useState<'record' | 'catalog'>('record');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch school details and cashier name
      const { data: profile } = await supabase.from('profiles').select('school_id, full_name').eq('id', user.id).single();
      if (profile) {
        setCashierName(profile.full_name || '');
        const { data: schoolData } = await supabase.from('schools').select('name, address, phone, logo_url, email').eq('id', profile.school_id).single();
        if (schoolData) setSchoolDetails(schoolData);
      }

      const { data: ayData, error: ayError } = await supabase
        .from('academic_years')
        .select('*')
        .eq('school_id', user.school_id)
        .order('label', { ascending: false });
      
      if (ayError) console.error("Erreur chargement années académiques:", ayError);

      let currentYearId = selectedYearId;
      let finalYears: any[] = [];
      if (ayData && ayData.length > 0) {
        const filtered = ayData.filter(y => y.status && y.status !== 'FUTURE' && y.status !== 'VIERGE' && y.label && y.label.trim() !== '');
        finalYears = filtered;
        setAcademicYears(finalYears);
        
        const yearExists = finalYears.some(y => y.id === currentYearId);
        if (!currentYearId || !yearExists) {
          const contextPreferredId = selectedAcademicYear?.id || activeAcademicYear?.id;
          const active =
            (contextPreferredId ? finalYears.find(y => y.id === contextPreferredId) : null) ||
            finalYears.find(y => y.is_active || y.status === 'ACTIVE') ||
            finalYears[0];
          currentYearId = active?.id || '';
          setSelectedYearId(currentYearId);
        }
      }

      const effCampusId = resolveEffectiveCampusId(user, currentCampusId, campuses);
      const allowUntaggedCampus = shouldIncludeUntaggedCampusRows(effCampusId, campuses);

      let catData;
      try {
        let query = supabase.from('supply_catalog')
          .select('*')
          .eq('school_id', user.school_id);
          
        if (effCampusId) {
          query = allowUntaggedCampus
            ? query.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
            : query.eq('campus_id', effCampusId);
        }
          
        query = query.order('category', { ascending: true })
          .order('label', { ascending: true });
        
        if (currentYearId) {
          query = query.or(`academic_year_id.eq.${currentYearId},academic_year_id.is.null`);
        }
        
        const { data, error } = await query;
        
        if (error && (error.code === '42703' || error?.message?.includes('schema cache'))) {
          let fallback = supabase.from('supply_catalog')
            .select('*')
            .eq('school_id', user.school_id);
          if (effCampusId) {
            fallback = allowUntaggedCampus
              ? fallback.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
              : fallback.eq('campus_id', effCampusId);
          }
          fallback = fallback.order('category', { ascending: true })
            .order('label', { ascending: true });
            
          const fRes = await fallback;
          catData = fRes.data;
        } else {
          catData = data;
        }
      } catch (e) {
        let fallback = supabase.from('supply_catalog')
          .select('*')
          .eq('school_id', user.school_id);
        if (effCampusId) {
          fallback = allowUntaggedCampus
            ? fallback.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
            : fallback.eq('campus_id', effCampusId);
        }
        fallback = fallback.order('category', { ascending: true })
          .order('label', { ascending: true });
          
        const fRes = await fallback;
        catData = fRes.data;
      }
      if (catData) {
        const normalizedCatalog = catData.map((item: any) => ({
          ...item,
          unit_measure: getItemUnitMeasure(item)
        }));
        setCatalog(normalizedCatalog);
      }

      const effectiveYearId = currentYearId || selectedYearId;
      const targetYearObj = finalYears.find((y: any) => y.id === effectiveYearId) || academicYears.find((y: any) => y.id === effectiveYearId);
      const suppliesScope = getAcademicYearScope(finalYears.length > 0 ? finalYears : academicYears, targetYearObj);

      // 4. Fetch Purchase History (from expenses) - isolé par école, annexe et session
      let expensesQuery = supabase
        .from('expenses')
        .select('*')
        .eq('school_id', user.school_id);
      
      if (effCampusId) {
        expensesQuery = allowUntaggedCampus
          ? expensesQuery.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
          : expensesQuery.eq('campus_id', effCampusId);
      }

      if (effectiveYearId) {
        if (suppliesScope.allowUntaggedLegacy) {
          expensesQuery = expensesQuery.or(`academic_year_id.eq.${effectiveYearId},academic_year_id.is.null`);
        } else {
          expensesQuery = expensesQuery.eq('academic_year_id', effectiveYearId);
        }
      }
      
      const { data: expensesData, error: expensesErr } = await expensesQuery
        .or('label.ilike.%ACHAT STOCK%,label.ilike.%AJUSTEMENT STOCK%')
        .order('expense_date', { ascending: false });

      if (expensesErr && (expensesErr.code === '42703' || expensesErr.message?.includes('schema cache'))) {
        let fbExp = supabase
          .from('expenses')
          .select('*')
          .eq('school_id', user.school_id);
        if (effCampusId) {
          fbExp = allowUntaggedCampus
            ? fbExp.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
            : fbExp.eq('campus_id', effCampusId);
        }
        const { data: fbExpData } = await fbExp
          .or('label.ilike.%ACHAT STOCK%,label.ilike.%AJUSTEMENT STOCK%')
          .order('expense_date', { ascending: false });
        setPurchaseHistory((fbExpData || []).filter((e: any) =>
          !effectiveYearId || e.academic_year_id === effectiveYearId || (suppliesScope.allowUntaggedLegacy && !e.academic_year_id)
        ));
      } else {
        setPurchaseHistory(expensesData || []);
      }

      let clsQuery = supabase
        .from('classes')
        .select('*')
        .eq('school_id', user.school_id);
        
      if (effCampusId) {
        clsQuery = allowUntaggedCampus
          ? clsQuery.or(`campus_id.eq.${effCampusId},campus_id.is.null`)
          : clsQuery.eq('campus_id', effCampusId);
      }
      
      const { data: clsData } = await clsQuery.order('name');
      if (clsData) setClasses(clsData);

      if (effectiveYearId) {
        let supData;
        try {
          let query = supabase.from('school_supplies')
            .select(`
              *,
              student:students(first_name, last_name, class:classes(name)),
              payments:supply_payments(*)
            `)
            .eq('school_id', user.school_id);
            
          const effSupplyCampusId = resolveEffectiveCampusId(user, currentCampusId, campuses);
          const allowUntaggedSales = shouldIncludeUntaggedCampusRows(effSupplyCampusId, campuses);
          if (effSupplyCampusId) {
            query = allowUntaggedSales
              ? query.or(`campus_id.eq.${effSupplyCampusId},campus_id.is.null`)
              : query.eq('campus_id', effSupplyCampusId);
          }
          
          query = query.order('created_at', { ascending: false });
          
          if (suppliesScope.allowUntaggedLegacy) {
            query = query.or(`academic_year_id.eq.${effectiveYearId},academic_year_id.is.null`);
          } else {
            query = query.eq('academic_year_id', effectiveYearId);
          }
          const { data, error } = await query;
          
          if (error && (error.code === '42703' || error.message?.includes('schema cache'))) {
            let fallback = supabase.from('school_supplies')
              .select(`
                *,
                student:students(first_name, last_name, class:classes(name)),
                payments:supply_payments(*)
              `)
              .eq('school_id', user.school_id);
            if (effSupplyCampusId) {
              fallback = allowUntaggedSales
                ? fallback.or(`campus_id.eq.${effSupplyCampusId},campus_id.is.null`)
                : fallback.eq('campus_id', effSupplyCampusId);
            }
            fallback = fallback.order('created_at', { ascending: false });
            
            const fRes = await fallback;
            supData = (fRes.data || []).filter((s: any) =>
              s.academic_year_id === effectiveYearId || (suppliesScope.allowUntaggedLegacy && !s.academic_year_id)
            );
          } else {
            supData = data;
          }
        } catch (e) {
          const effSupplyCampusId = resolveEffectiveCampusId(user, currentCampusId, campuses);
          const allowUntaggedSales = shouldIncludeUntaggedCampusRows(effSupplyCampusId, campuses);
          let fallback = supabase.from('school_supplies')
            .select(`
              *,
              student:students(first_name, last_name, class:classes(name)),
              payments:supply_payments(*)
            `)
            .eq('school_id', user.school_id);
          if (effSupplyCampusId) {
            fallback = allowUntaggedSales
              ? fallback.or(`campus_id.eq.${effSupplyCampusId},campus_id.is.null`)
              : fallback.eq('campus_id', effSupplyCampusId);
          }
          fallback = fallback.order('created_at', { ascending: false });
          
          const fRes = await fallback;
          supData = (fRes.data || []).filter((s: any) =>
            s.academic_year_id === effectiveYearId || (suppliesScope.allowUntaggedLegacy && !s.academic_year_id)
          );
        }
        
        let currentYearTotal = 0;
        let receivedHTG = 0;
        let receivedUSD = 0;
        let receivedTotal = 0;

        if (supData && supData.length > 0) {
           currentYearTotal = supData.filter((s: any) => s.status !== 'ANNULE').reduce((acc: any, s: any) => acc + Number(s.amount_htg_equivalent || s.total_amount || 0), 0);
           
           supData.forEach((s: any) => {
             if (s.status !== 'ANNULE' && s.payments) {
               s.payments.forEach((p: any) => {
                 const amt = Number(p.amount || 0);
                 const htgEq = Number(p.amount_htg_equivalent || p.amount || 0);
                 receivedTotal += htgEq;
                 if (p.currency === 'USD') receivedUSD += amt;
                 else receivedHTG += amt;
               });
             }
           });
        }

        setSalesStats({ currentYear: currentYearTotal, allTime: 0, receivedHTG, receivedUSD, receivedTotal });

        if (supData) {
          const enriched = supData.map(s => ({
            ...s,
            paid_amount: s.payments?.reduce((acc: number, p: any) => acc + p.amount, 0) || 0
          }));
          setRecords(enriched);
        }
      }
    } catch (err: any) {
      console.error("Critical Load Error:", err.message);
    } finally {
      setLoading(false);
    }
  }, [user.school_id, user.campus_id, selectedYearId, currentCampusId, campuses]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    const handleYearUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user?.school_id && detail.schoolId !== user.school_id) return;
      if (detail?.activeYearId) {
        setSelectedYearId(detail.activeYearId);
      } else {
        fetchData();
      }
    };
    window.addEventListener('edunova_academic_year_updated', handleYearUpdate);
    return () => window.removeEventListener('edunova_academic_year_updated', handleYearUpdate);
  }, [user?.school_id, fetchData]);

  useEffect(() => {
    const loadStudents = async () => {
      if (modalClassId && modalClassId.toLowerCase() !== 'all') {
        const { data } = await supabase
          .from('students')
          .select('id, first_name, last_name')
          .eq('school_id', user.school_id)
          .eq('class_id', modalClassId)
          .order('last_name');
        setAvailableStudents(data || []);
      }
    };
    loadStudents();
  }, [modalClassId, user.school_id]);

  // --- GESTION & ERGONOMIE DES FOURNISSEURS ET RÉAPPROVISIONNEMENTS ---
  const knownSuppliers = useMemo(() => {
    const defaults = ['HENRY DESCHAMPS', 'infostars', 'Maison Henri Deschamps', 'Fournitures Scolaires SA', 'Papeterie Centrale', 'Imprimerie Haïtienne'];
    const set = new Set<string>(defaults);
    purchaseHistory.forEach(p => {
      if (p.description) {
        const match = p.description.match(/Fournisseur:\s*([^.]+)/i);
        if (match && match[1]) {
          const name = match[1].trim();
          if (name) set.add(name);
        }
      }
    });
    return Array.from(set).sort();
  }, [purchaseHistory]);

  const lowStockEligibleItems = useMemo(() => {
    return catalog.filter(i => i.category !== 'Service' && (i.stock_quantity || 0) <= (i.low_stock_threshold || 5));
  }, [catalog]);

  const batchTotalOrderQuantity = useMemo(() => {
    return batchItems.reduce((acc, r) => acc + (Math.max(0, parseInt(r.quantity, 10)) || 0), 0);
  }, [batchItems]);

  const batchTotalDisbursement = useMemo(() => {
    return batchItems.reduce((acc, r) => {
      const q = Math.max(0, parseInt(r.quantity, 10)) || 0;
      const c = Math.max(0, parseFloat(r.unit_cost)) || 0;
      return acc + (q * c);
    }, 0);
  }, [batchItems]);

  const batchTotalCurrentStock = useMemo(() => {
    return batchItems.reduce((acc, r) => {
      if (!r.item_id) return acc;
      const item = catalog.find(i => i.id === r.item_id);
      return acc + (item?.stock_quantity || 0);
    }, 0);
  }, [batchItems, catalog]);

  const getLastPurchaseInfo = useCallback((itemId: string) => {
    const item = catalog.find(i => i.id === itemId);
    if (!item) return null;

    const targetLabel = item.label.trim().toLowerCase();
    const extractPurchasedName = (rawLabel: string) =>
      rawLabel
        .replace(/^(ACHAT|AJUSTEMENT)\s+STOCK\s*:\s*/i, '')
        .replace(/\s*\([^)]*\)\s*$/, '')
        .trim()
        .toLowerCase();

    const lastExp =
      purchaseHistory.find(p => p.label && extractPurchasedName(p.label) === targetLabel) ||
      purchaseHistory.find(p => p.label && p.label.toLowerCase().includes(targetLabel));
    if (!lastExp) return null;

    let supplier = '';
    let unitCost = 0;
    const desc = String(lastExp.description || '');
    const lbl = String(lastExp.label || '');

    if (desc) {
      const suppMatch = desc.match(/Fournisseur:\s*([^.]+)/i);
      if (suppMatch && suppMatch[1]) supplier = suppMatch[1].trim();

      const costMatch = desc.match(/(?:Coût unitaire|P\.U)\s*:\s*([\d\s\u00A0\u202F.,]+)/i);
      if (costMatch && costMatch[1]) {
        const cleaned = costMatch[1]
          .replace(/[\s\u00A0\u202F]/g, '')
          .replace(/,(?=\d{3}(?:\D|$))/g, '')
          .replace(',', '.')
          .replace(/\.+$/, '');
        const parsed = parseFloat(cleaned);
        if (Number.isFinite(parsed) && parsed > 0) unitCost = parsed;
      }
    }

    const qtyMatch = lbl.match(/\((\d+(?:[.,]\d+)?)\s*(?:unit|pi[eè]ce|bo[iî]te|kit|lot|cahier|ex|rame|aune|paire|\+)?/i);
    const parsedQty = qtyMatch ? parseFloat(qtyMatch[1].replace(',', '.')) : 0;
    const totalAmount = Number(lastExp.amount || 0);

    // Garde-fou : si la regex de coût unitaire a été tronquée (ex: "3" au lieu de "3 000"),
    // on recalcule le coût réel à partir du montant total / quantité de la dépense.
    if (totalAmount > 0 && parsedQty > 0) {
      const derivedUnit = Math.round((totalAmount / parsedQty) * 100) / 100;
      if (!unitCost || Math.abs(unitCost * parsedQty - totalAmount) > totalAmount * 0.08) {
        unitCost = derivedUnit;
      }
    }

    return {
      supplier,
      unitCost: unitCost || (item.unit_price ? Math.round(item.unit_price * 0.6) : 0),
      date: lastExp.expense_date,
      amount: totalAmount
    };
  }, [catalog, purchaseHistory]);

  const handleSelectPurchaseItem = (itemId: string) => {
    const item = catalog.find(i => i.id === itemId);
    const lastInfo = getLastPurchaseInfo(itemId);
    
    setPurchaseFormData(prev => ({
      ...prev,
      item_id: itemId,
      unit_cost: lastInfo?.unitCost ? lastInfo.unitCost.toString() : (item?.unit_price ? Math.round(item.unit_price * 0.6).toString() : prev.unit_cost),
      supplier: lastInfo?.supplier || prev.supplier || (knownSuppliers[0] || ''),
    }));
    setNewSellingPriceInPurchase(item?.unit_price ? item.unit_price.toString() : '');
    setUpdateCatalogPriceInPurchase(false);
    setNewThresholdInPurchase(item?.low_stock_threshold !== undefined ? item.low_stock_threshold.toString() : '5');
    setUpdateThresholdInPurchase(false);
  };

  const handleQuickRestock = (item: CatalogItem) => {
    const lastInfo = getLastPurchaseInfo(item.id);
    setPurchaseMode('single');
    setPurchaseFormData({
      item_id: item.id,
      quantity: '10',
      unit_cost: lastInfo?.unitCost ? lastInfo.unitCost.toString() : (item.unit_price ? Math.round(item.unit_price * 0.6).toString() : '0'),
      supplier: lastInfo?.supplier || (knownSuppliers[0] || ''),
      date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
    });
    setNewSellingPriceInPurchase(item.unit_price ? item.unit_price.toString() : '');
    setUpdateCatalogPriceInPurchase(false);
    setNewThresholdInPurchase(item.low_stock_threshold !== undefined ? item.low_stock_threshold.toString() : '5');
    setUpdateThresholdInPurchase(false);
    setShowPurchaseModal(true);
  };

  const handleSaveQuickPrice = async () => {
    if (!editingPriceItem || !canEditPrices) {
      toast.error("Autorisation insuffisante : Seule la Direction, l'Économe ou la Comptabilité peut modifier les prix.");
      return;
    }
    const newP = parseFloat(editingPriceItem.new_price);
    if (isNaN(newP) || newP <= 0) {
      toast.error("Veuillez saisir un prix de vente valide.");
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await supabase
        .from('supply_catalog')
        .update({ unit_price: newP })
        .eq('id', editingPriceItem.id)
        .eq('school_id', user.school_id);

      if (error) throw error;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        entity_id: editingPriceItem.id,
        details: { type: 'update_selling_price', previous: editingPriceItem.current_price, new: newP }
      });

      toast.success(`Succès : Nouveau prix de vente fixé à ${newP.toLocaleString()} HTG pour "${editingPriceItem.label}"`);
      setEditingPriceItem(null);
      fetchData();
    } catch (err: any) {
      toast.error("Erreur mise à jour prix : " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFillLowStockBatch = () => {
    const lowOrOut = catalog.filter(i => i.category !== 'Service' && (i.stock_quantity || 0) <= (i.low_stock_threshold || 5));
    if (lowOrOut.length === 0) {
      toast.info("Aucun article physique en alerte de stock bas ou en rupture !");
      return;
    }
    const rows = lowOrOut.map(i => {
      const lastInfo = getLastPurchaseInfo(i.id);
      const threshold = i.low_stock_threshold || 5;
      const currentStock = i.stock_quantity || 0;
      // Objectif de sécurité : couvrir 3x le seuil minimal
      const targetStock = Math.max(10, threshold * 3);
      const needed = Math.max(5, targetStock - currentStock);
      return {
        item_id: i.id,
        quantity: needed.toString(),
        unit_cost: lastInfo?.unitCost ? lastInfo.unitCost.toString() : (i.unit_price ? Math.round(i.unit_price * 0.6).toString() : '0')
      };
    });
    setPurchaseMode('batch');
    setBatchItems(rows);
    if (!batchSupplier && knownSuppliers.length > 0) {
      setBatchSupplier(knownSuppliers[0]);
    }
    setShowPurchaseModal(true);
    toast.success(`✨ ${rows.length} article(s) en alerte de stock importé(s) dans le bon de commande !`);
  };

  const handleRecordBatchPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchSupplier.trim()) {
      toast.error("Veuillez indiquer ou sélectionner un fournisseur.");
      return;
    }

    // Validation stricte des quantités négatives
    const hasNegativeQty = batchItems.some(r => r.item_id && parseFloat(r.quantity) < 0);
    if (hasNegativeQty) {
      toast.error("Validation bloquée : Aucune quantité ne peut être négative dans le bon de commande.");
      return;
    }

    // Validation stricte des coûts négatifs
    const hasNegativeCost = batchItems.some(r => r.item_id && parseFloat(r.unit_cost) < 0);
    if (hasNegativeCost) {
      toast.error("Validation bloquée : Le coût unitaire d'achat ne peut pas être négatif.");
      return;
    }

    const validRows = batchItems.filter(r => r.item_id && parseFloat(r.quantity) > 0);
    if (validRows.length === 0) {
      toast.error("Veuillez renseigner au moins un article avec une quantité strictement supérieure à 0.");
      return;
    }

    setIsSubmitting(true);
    try {
      let successCount = 0;
      for (const row of validRows) {
        const item = catalog.find(i => i.id === row.item_id);
        if (!item) continue;

        const qty = parseFloat(row.quantity);
        const cost = parseFloat(row.unit_cost) || 0;
        const total = qty * cost;

        // 1. Create Expense
        const { error: expError } = await supabase.from('expenses').insert([{
          school_id: user.school_id,
          campus_id: user.campus_id || currentCampusId || null,
          academic_year_id: selectedYearId,
          label: `ACHAT STOCK: ${item.label} (${qty} unités)`,
          amount: total,
          expense_date: batchDate,
          description: `Fournisseur: ${batchSupplier.trim()}. Coût unitaire: ${cost} G.`,
          category_legacy: 'Fournitures Scolaires', currency: 'HTG', exchange_rate_applied: 1, amount_htg_equivalent: total
        }]);
        if (expError) throw expError;

        // 2. Update Stock
        const newStock = (item.stock_quantity || 0) + qty;
        const { error: stockError } = await supabase
          .from('supply_catalog')
          .update({ stock_quantity: newStock })
          .eq('school_id', user.school_id)
          .eq('id', item.id);

        if (stockError) throw stockError;

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'UPDATE',
          entity_type: 'settings',
          entity_id: item.id,
          details: { type: 'stock_replenishment', qty, previous: item.stock_quantity, new: newStock, supplier: batchSupplier.trim() }
        });
        successCount++;
      }

      toast.success(`Succès : ${successCount} article(s) réapprovisionné(s) auprès de "${batchSupplier.trim()}" !`);
      setShowPurchaseModal(false);
      fetchData();
    } catch (err: any) {
      toast.error("Erreur réapprovisionnement groupé : " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecordPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseFormData.supplier?.trim()) {
      toast.error("Veuillez indiquer ou sélectionner le partenaire fournisseur.");
      return;
    }

    const rawQty = parseFloat(purchaseFormData.quantity);
    if (isNaN(rawQty) || rawQty <= 0) {
      toast.error("Validation bloquée : La quantité réceptionnée doit être un nombre strictement supérieur à 0.");
      return;
    }

    const rawCost = parseFloat(purchaseFormData.unit_cost);
    if (isNaN(rawCost) || rawCost < 0) {
      toast.error("Validation bloquée : Le coût unitaire d'achat ne peut pas être négatif.");
      return;
    }

    if (updateThresholdInPurchase) {
      const thresh = parseFloat(newThresholdInPurchase);
      if (isNaN(thresh) || thresh < 0) {
        toast.error("Validation bloquée : Le seuil de stock critique ne peut pas être négatif.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const item = catalog.find(i => i.id === purchaseFormData.item_id);
      if (!item) throw new Error("Article non trouvé");

      const qty = rawQty;
      const cost = rawCost;
      const total = qty * cost;

      // 1. Create Expense
      const { error: expError } = await supabase.from('expenses').insert([{
        school_id: user.school_id,
        campus_id: user.campus_id || currentCampusId || null,
        academic_year_id: selectedYearId,
        label: `ACHAT STOCK: ${item.label} (${qty} unités)`,
        amount: total,
        expense_date: purchaseFormData.date,
        description: `Fournisseur: ${purchaseFormData.supplier}. Coût unitaire: ${cost} G.`,
        category_legacy: 'Fournitures Scolaires', currency: 'HTG', exchange_rate_applied: 1, amount_htg_equivalent: total
      }]);

      if (expError) throw expError;

      // 2. Update Stock & Optionally Selling Price & Critical Threshold
      const newStock = (item.stock_quantity || 0) + qty;
      const updatePayload: any = { stock_quantity: newStock };
      
      let priceMsg = "";
      if (canEditPrices && updateCatalogPriceInPurchase && parseFloat(newSellingPriceInPurchase) > 0) {
        const newSelling = parseFloat(newSellingPriceInPurchase);
        updatePayload.unit_price = newSelling;
        priceMsg += ` | Prix cession : ${newSelling.toLocaleString()} HTG`;
      }

      if (updateThresholdInPurchase && parseFloat(newThresholdInPurchase) >= 0) {
        const newThresh = parseFloat(newThresholdInPurchase);
        updatePayload.low_stock_threshold = newThresh;
        priceMsg += ` | Seuil critique : ${newThresh}`;
      }

      const { error: stockError } = await supabase
        .from('supply_catalog')
        .update(updatePayload)
        .eq('school_id', user.school_id)
        .eq('id', item.id);

      if (stockError) throw stockError;

      // 3. Log
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        entity_id: item.id,
        details: { 
          type: 'stock_replenishment', 
          qty, 
          previous: item.stock_quantity, 
          new: newStock, 
          updatedSellingPrice: updatePayload.unit_price || item.unit_price,
          updatedLowStockThreshold: updatePayload.low_stock_threshold || item.low_stock_threshold
        }
      });

      toast.success("Stock réapprovisionné et dépense enregistrée" + priceMsg);
      setShowPurchaseModal(false);
      fetchData();
    } catch (err: any) {
      toast.error("Erreur réapprovisionnement: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getItemUnitMeasure = (item: any) => {
    return resolveItemUnit(item);
  };

  const getItemCleanDiscipline = (item: any) => {
    return extractCleanDiscipline(item.discipline_name);
  };

  const distinctUnitsSummary = useMemo(() => {
    const unitsMap = new Map<string, number>();
    catalog.forEach(item => {
      const u = resolveItemUnit(item);
      unitsMap.set(u, (unitsMap.get(u) || 0) + (item.stock_quantity || 0));
    });
    return Array.from(unitsMap.entries()).filter(([_, count]) => count > 0);
  }, [catalog]);

  // Article sélectionné pour le réapprovisionnement unitaire
  const selectedRestockItemGlobal = useMemo(() => {
    return catalog.find(i => i.id === purchaseFormData.item_id) || null;
  }, [catalog, purchaseFormData.item_id]);

  // Récapitulatif chronologique des 5 derniers mouvements de stock pour l'article sélectionné
  const recentStockMovements = useMemo(() => {
    if (!selectedRestockItemGlobal) return [];

    const itemUnit = getItemUnitMeasure(selectedRestockItemGlobal);
    const cleanItemLabel = (selectedRestockItemGlobal.label || '').trim().toLowerCase();
    const movements: Array<{
      id: string;
      rawDate: string;
      dateFormatted: string;
      timeFormatted?: string;
      type: 'IN' | 'OUT' | 'ADJUSTMENT';
      typeLabel: string;
      subType: string;
      quantity: number;
      formattedQuantity: string;
      partnerOrBeneficiary: string;
      subDetail?: string;
      amountFormatted?: string;
    }> = [];

    // 1. Entrées de stock (Achats / Réceptions fournisseurs et ajustements positifs par dépenses)
    purchaseHistory.forEach((p: any) => {
      const pLabel = (p.label || '').toLowerCase();
      if (!pLabel.includes(cleanItemLabel)) return;

      const isAchat = pLabel.includes('achat stock');
      const isAjustement = pLabel.includes('ajustement stock');

      if (isAchat) {
        let qty = 0;
        const qMatch = p.label.match(/\((\d+(?:\.\d+)?)\s*unités?\)/i);
        if (qMatch && qMatch[1]) {
          qty = parseFloat(qMatch[1]);
        } else {
          const costMatch = p.description?.match(/Coût unitaire:\s*([\d.]+)/i);
          if (costMatch && parseFloat(costMatch[1]) > 0 && p.amount) {
            qty = Math.round(p.amount / parseFloat(costMatch[1]));
          } else {
            qty = 1;
          }
        }

        let supplier = 'Fournisseur partenaire';
        if (p.description) {
          const suppMatch = p.description.match(/Fournisseur:\s*([^.]+)/i);
          if (suppMatch && suppMatch[1]) supplier = suppMatch[1].trim();
        }

        const rawDate = p.expense_date || p.created_at || '';
        const d = rawDate ? new Date(rawDate) : new Date();

        movements.push({
          id: `in-${p.id}`,
          rawDate,
          dateFormatted: d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
          timeFormatted: rawDate.includes('T') ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : undefined,
          type: 'IN',
          typeLabel: 'Entrée Stock',
          subType: 'Achat Fournisseur',
          quantity: qty,
          formattedQuantity: `+${formatQuantityWithUnit(qty, itemUnit)}`,
          partnerOrBeneficiary: supplier,
          subDetail: "Bon d'entrée magasin",
          amountFormatted: p.amount ? `${Number(p.amount).toLocaleString()} HTG` : undefined
        });
      } else if (isAjustement) {
        const diffMatch = p.label.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
        const diff = diffMatch ? parseFloat(diffMatch[1]) : 0;
        const rawDate = p.expense_date || p.created_at || '';
        const d = rawDate ? new Date(rawDate) : new Date();

        movements.push({
          id: `adj-exp-${p.id}`,
          rawDate,
          dateFormatted: d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
          timeFormatted: rawDate.includes('T') ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : undefined,
          type: 'ADJUSTMENT',
          typeLabel: 'Régularisation',
          subType: 'Inventaire physique',
          quantity: diff,
          formattedQuantity: `${diff >= 0 ? '+' : ''}${formatQuantityWithUnit(diff, itemUnit)}`,
          partnerOrBeneficiary: p.description || 'Régularisation inventaire',
          subDetail: 'Ajustement comptabilisé',
          amountFormatted: p.amount ? `${Number(p.amount).toLocaleString()} HTG` : undefined
        });
      }
    });

    // 2. Sorties de stock (Ventes directes & Distributions élèves)
    records.forEach((r: SupplyRecord) => {
      const matchesId = r.catalog_item_id && r.catalog_item_id === selectedRestockItemGlobal.id;
      const matchesLabel = r.description && r.description.trim().toLowerCase() === cleanItemLabel;
      if (!matchesId && !matchesLabel) return;

      const qty = r.quantity ? Math.abs(r.quantity) : 1;
      const studentFullName = r.student ? `${r.student.first_name || ''} ${r.student.last_name || ''}`.trim() : '';
      const studentClass = r.student?.class?.name ? `(${r.student.class.name})` : '';
      const beneficiary = studentFullName ? `${studentFullName} ${studentClass}`.trim() : 'Élève / Cession comptoir';

      const rawDate = r.created_at || '';
      const d = rawDate ? new Date(rawDate) : new Date();

      movements.push({
        id: `out-${r.id}`,
        rawDate,
        dateFormatted: d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
        timeFormatted: rawDate.includes('T') ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : undefined,
        type: 'OUT',
        typeLabel: 'Sortie Vente',
        subType: 'Distribution Élève',
        quantity: -qty,
        formattedQuantity: `-${formatQuantityWithUnit(qty, itemUnit)}`,
        partnerOrBeneficiary: beneficiary,
        subDetail: r.transaction_id ? `Reçu #${r.transaction_id.slice(0, 8)}` : 'Distribution matérielle',
        amountFormatted: r.total_amount ? `${Number(r.total_amount).toLocaleString()} HTG` : undefined
      });
    });

    // 3. Ajustements d'inventaire manuels depuis audit_logs
    selectedItemAuditLogs.forEach((log: any) => {
      if (log.details?.type === 'inventory_manual_adjustment') {
        const diff = typeof log.details.difference === 'number' ? log.details.difference : 0;
        const rawDate = log.created_at || '';
        const d = rawDate ? new Date(rawDate) : new Date();
        const reason = log.details.reason || 'Comptage physique';

        // Éviter les doublons avec les écritures de régularisation déjà enregistrées dans les dépenses
        const isDuplicate = movements.some(m => m.type === 'ADJUSTMENT' && m.rawDate && rawDate && Math.abs(new Date(m.rawDate).getTime() - new Date(rawDate).getTime()) < 60000);
        if (!isDuplicate) {
          movements.push({
            id: `adj-log-${log.id}`,
            rawDate,
            dateFormatted: d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }),
            timeFormatted: rawDate.includes('T') ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : undefined,
            type: 'ADJUSTMENT',
            typeLabel: 'Régularisation',
            subType: 'Inventaire physique',
            quantity: diff,
            formattedQuantity: `${diff >= 0 ? '+' : ''}${formatQuantityWithUnit(diff, itemUnit)}`,
            partnerOrBeneficiary: `Inventaire (${reason})`,
            subDetail: `Stock : ${log.details.previousStock ?? '?'} ➔ ${log.details.newStock ?? '?'}`,
            amountFormatted: undefined
          });
        }
      }
    });

    // Trier chronologiquement par date décroissante et conserver uniquement les 5 derniers
    return movements
      .sort((a, b) => new Date(b.rawDate || 0).getTime() - new Date(a.rawDate || 0).getTime())
      .slice(0, 5);
  }, [selectedRestockItemGlobal, purchaseHistory, records, selectedItemAuditLogs]);

  const handleQuickSaveUnit = async (item: CatalogItem, newUnit: string) => {
    try {
      const cleanDisc = extractCleanDiscipline(item.discipline_name) || '';
      const encodedDisc = encodeDisciplineWithUnit(cleanDisc, newUnit);

      const payloadWithUnit: any = {
        discipline_name: encodedDisc,
        unit_measure: newUnit
      };

      const payloadFallback: any = {
        discipline_name: encodedDisc
      };

      const { error: err1 } = await supabase
        .from('supply_catalog')
        .update(payloadWithUnit)
        .eq('id', item.id)
        .eq('school_id', user.school_id);

      if (err1) {
        await supabase
          .from('supply_catalog')
          .update(payloadFallback)
          .eq('id', item.id)
          .eq('school_id', user.school_id);
      }

      setCatalog(prev => prev.map(i => i.id === item.id ? { ...i, unit_measure: newUnit, discipline_name: encodedDisc } : i));
      toast.success(`Unité de "${item.label}" mise à jour en "${newUnit}" !`);
      setQuickUnitItem(null);
    } catch (err: any) {
      toast.error("Erreur lors de la mise à jour de l'unité: " + (err.message || 'Échec'));
    }
  };

  const handleMigrateCatalogUnits = async () => {
    setIsMigratingUnits(true);
    try {
      const { data: items, error } = await supabase
        .from('supply_catalog')
        .select('*')
        .eq('school_id', user.school_id);

      if (error && error.code !== 'PGRST116') {
        throw error;
      }

      if (!items || items.length === 0) {
        toast.info("Aucun article dans le catalogue à harmoniser.");
        setIsMigratingUnits(false);
        return;
      }

      let updatedCount = 0;
      for (const item of items) {
        const unit = resolveItemUnit(item);
        const cleanDisc = extractCleanDiscipline(item.discipline_name) || '';
        const encodedDisc = encodeDisciplineWithUnit(cleanDisc, unit);

        const basePayload: any = {
          discipline_name: encodedDisc
        };

        const { error: err1 } = await supabase
          .from('supply_catalog')
          .update({ ...basePayload, unit_measure: unit })
          .eq('id', item.id)
          .eq('school_id', user.school_id);

        if (err1) {
          await supabase
            .from('supply_catalog')
            .update(basePayload)
            .eq('id', item.id)
            .eq('school_id', user.school_id);
        }
        updatedCount++;
      }

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        details: { type: 'migrate_catalog_units', count: updatedCount }
      });

      toast.success(`✅ Harmonisation : ${updatedCount} article(s) dotés de leur unité réelle (Aunes, Rames, Exemplaires, Boîtes...) !`);
      fetchData();
    } catch (err: any) {
      console.error("Erreur harmonisation unités catalogue:", err);
      toast.error("Erreur harmonisation : " + (err.message || "Échec de l'harmonisation"));
    } finally {
      setIsMigratingUnits(false);
    }
  };

  const handleSaveCatalog = async (e: React.FormEvent) => {
    e.preventDefault();

    if (parseFloat(catalogFormData.stock_quantity) < 0) {
      toast.error("Validation bloquée : La quantité en stock ne peut pas être négative.");
      return;
    }
    if (parseFloat(catalogFormData.low_stock_threshold) < 0) {
      toast.error("Validation bloquée : Le seuil de réapprovisionnement ne peut pas être négatif.");
      return;
    }

    setIsSubmitting(true);
    try {
      const selectedUnit = catalogFormData.unit_measure || 'Pièce';
      const unitTag = `[Unité: ${selectedUnit}]`;
      const cleanDisc = (catalogFormData.discipline_name || '').replace(/\[Unité:[^\]]+\]/g, '').trim();
      const encodedDiscipline = cleanDisc ? `${cleanDisc} ${unitTag}` : unitTag;

      const basePayload: any = {
        school_id: user.school_id,
        campus_id: user.campus_id || currentCampusId || null,
        label: catalogFormData.label,
        unit_price: parseFloat(catalogFormData.unit_price) || 0,
        category: catalogFormData.category || 'Fourniture',
        currency: catalogFormData.currency || 'HTG',
        planned_exchange_rate: parseFloat(catalogFormData.planned_exchange_rate) || 1,
        stock_quantity: parseFloat(catalogFormData.stock_quantity) || 0,
        low_stock_threshold: parseFloat(catalogFormData.low_stock_threshold) || 5,
        discipline_name: catalogFormData.discipline_name || null
      };

      if (selectedYearId) {
        basePayload.academic_year_id = selectedYearId;
      }

      // Progression of fallback payloads if table columns do not exist in schema cache
      const payloadAttempts = [
        // 1. Primary attempt: Direct unit_measure column + encoded discipline
        { ...basePayload, unit_measure: selectedUnit, discipline_name: encodedDiscipline },

        // 2. Fallback: Strip unit_measure, encode in discipline_name
        { ...basePayload, discipline_name: encodedDiscipline },

        // 3. Fallback without academic_year_id and low_stock_threshold
        (() => {
          const { academic_year_id, low_stock_threshold, ...p } = basePayload;
          return { ...p, discipline_name: encodedDiscipline };
        })(),

        // 4. Fallback without currency, planned_exchange_rate, stock_quantity
        (() => {
          const { academic_year_id, low_stock_threshold, currency, planned_exchange_rate, stock_quantity, ...p } = basePayload;
          return { ...p, discipline_name: encodedDiscipline };
        })()
      ];

      let savedRecord: any = null;
      let lastError: any = null;

      for (const attemptPayload of payloadAttempts) {
        try {
          if (catalogFormData.id) {
            const { error } = await supabase
              .from('supply_catalog')
              .update(attemptPayload)
              .eq('id', catalogFormData.id)
              .eq('school_id', user.school_id);

            if (!error) {
              savedRecord = { id: catalogFormData.id };
              lastError = null;
              break;
            }
            lastError = error;
          } else {
            const { data, error } = await supabase
              .from('supply_catalog')
              .insert([attemptPayload])
              .select()
              .single();

            if (!error && data) {
              savedRecord = data;
              lastError = null;
              break;
            }
            lastError = error;
          }
        } catch (err: any) {
          lastError = err;
        }
      }

      if (lastError && !savedRecord) {
        throw lastError;
      }

      if (catalogFormData.id) {
        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'UPDATE',
          entity_type: 'settings',
          entity_id: catalogFormData.id,
          details: { 
            type: 'supply_catalog', 
            label: catalogFormData.label, 
            price: catalogFormData.unit_price,
            is_local_deviation: !isSiegeActive,
            campus_id: currentCampusId,
            campus_name: campuses?.find(c => c.id === currentCampusId)?.name,
            deviation_alert: !isSiegeActive ? "MODIFICATION LOCALE DE TARIF DE FOURNITURE" : undefined
          }
        });
        toast.success("Article du catalogue mis à jour avec succès.");
      } else {
        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'CREATE',
          entity_type: 'settings',
          entity_id: savedRecord?.id || 'NEW',
          details: { 
            type: 'supply_catalog', 
            label: catalogFormData.label, 
            price: catalogFormData.unit_price,
            is_local_deviation: !isSiegeActive,
            campus_id: currentCampusId,
            campus_name: campuses?.find(c => c.id === currentCampusId)?.name,
            deviation_alert: !isSiegeActive ? "CRÉATION LOCALE COMPTABILISÉE" : undefined
          }
        });
        toast.success("Nouvel article ajouté au catalogue !");
      }

      if (!isSiegeActive) {
        toast.warning(`Alerte Traçabilité : Modification d'un article du catalogue par l'annexe locale "${campuses?.find(c => c.id === currentCampusId)?.name || 'locale'}" signalée au Siège Social.`);
      }

      setShowCatalogModal(false);
      setCatalogFormData({ id: '', label: '', unit_price: '', category: 'Fourniture', currency: 'HTG', planned_exchange_rate: '132.50', stock_quantity: '', low_stock_threshold: '5', discipline_name: '', unit_measure: 'Pièce' });
      fetchData();
    } catch (err: any) {
      toast.error("Erreur catalogue : " + (err.message || "Impossible d'enregistrer l'article"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveInventoryAdjustment = async (data: {
    itemId: string;
    adjustmentType: 'set' | 'add' | 'subtract';
    quantity: number;
    newStock: number;
    reason: string;
    createExpense: boolean;
    costPerUnit?: number;
  }) => {
    setIsSubmitting(true);
    try {
      const item = catalog.find(i => i.id === data.itemId);
      if (!item) throw new Error("Article introuvable dans le catalogue");

      const previousStock = item.stock_quantity ?? 0;
      const difference = data.newStock - previousStock;

      const { error: updateErr } = await supabase
        .from('supply_catalog')
        .update({ stock_quantity: data.newStock })
        .eq('id', item.id)
        .eq('school_id', user.school_id);

      if (updateErr) throw updateErr;

      if (data.createExpense && difference > 0 && data.costPerUnit && data.costPerUnit > 0) {
        const totalExpense = difference * data.costPerUnit;
        await supabase.from('expenses').insert([{
          school_id: user.school_id,
          campus_id: user.campus_id || currentCampusId || null,
          academic_year_id: selectedYearId,
          label: `AJUSTEMENT STOCK: ${item.label} (+${difference})`,
          amount: totalExpense,
          expense_date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0],
          description: `Régularisation inventaire matériel (${data.reason}). P.U: ${data.costPerUnit} HTG.`,
          category_legacy: 'Fournitures Scolaires',
          currency: 'HTG',
          exchange_rate_applied: 1,
          amount_htg_equivalent: totalExpense
        }]);
      }

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        entity_id: item.id,
        details: {
          type: 'inventory_manual_adjustment',
          label: item.label,
          category: item.category,
          previousStock,
          newStock: data.newStock,
          difference,
          reason: data.reason
        }
      });

      toast.success(`✅ Stock de "${item.label}" mis à jour : ${previousStock} ➔ ${data.newStock} !`);
      setAdjustingStockItem(null);
      fetchData();
    } catch (err: any) {
      console.error("Erreur ajustement inventaire:", err);
      toast.error("Échec de l'ajustement de stock : " + (err.message || "Erreur inconnue"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleItemSelect = (itemId: string) => {
    const item = catalog.find(i => i.id === itemId);
    if (item) {
      setFormData(prev => ({
        ...prev,
        catalog_item_id: itemId,
        description: item.label,
        total_amount: item.unit_price.toString()
      }));
    }
  };

  useEffect(() => {
    const checkExisting = async () => {
      if (selectedStudent && selectedYearId) {
        const { data } = await supabase
          .from('school_supplies')
          .select('*, payments:supply_payments(*)')
          .eq('student_id', selectedStudent.id)
          .eq('academic_year_id', selectedYearId)
          .maybeSingle();
        
        if (data) {
          setExistingSupply(data);
          const totalPaid = data.payments?.reduce((acc: number, p: any) => acc + p.amount, 0) || 0;
          setFormData(prev => ({
            ...prev,
            catalog_item_id: data.catalog_item_id || '',
            description: data.description || '',
            total_amount: data.total_amount?.toString() || '0',
            paid_amount_existing: totalPaid
          }));
        } else {
          setExistingSupply(null);
          setFormData(prev => ({ 
            ...prev, catalog_item_id: '', description: '', total_amount: '', paid_amount_existing: 0 
          }));
        }
      }
    };
    checkExisting();
  }, [selectedStudent, selectedYearId]);

  const handleSaveSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !selectedYearId || !user.school_id) return;

    setIsSubmitting(true);
    try {
      let supplyId = existingSupply?.id;
      const versementAmount = parseFloat(formData.payment_amount || '0');

      if (!supplyId) {
        const payload: any = {
          school_id: user.school_id,
          campus_id: user.campus_id || currentCampusId || null,
          student_id: selectedStudent.id,
          catalog_item_id: formData.catalog_item_id || null,
          description: formData.description,
          total_amount: parseFloat(formData.total_amount)
        };

        if (selectedYearId) {
          payload.academic_year_id = selectedYearId;
        }

        const { data: newSup, error: supErr } = await supabase
          .from('school_supplies')
          .insert([payload])
          .select().single();
        
        if (supErr) {
          if (supErr.code === '42703' || supErr.message?.includes('schema cache')) {
            const { academic_year_id, ...fallback } = payload;
            const { data: retrySup, error: retryErr } = await supabase
              .from('school_supplies')
              .insert([fallback])
              .select().single();
            if (retryErr) throw retryErr;
            supplyId = retrySup.id;
          } else {
            throw supErr;
          }
        } else {
          supplyId = newSup.id;
        }

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'CREATE',
          entity_type: 'payment',
          entity_id: supplyId,
          details: { type: 'school_supplies_record', student_id: selectedStudent.id, student_name: formatStudentName(selectedStudent.last_name, selectedStudent.first_name).fullName, amount: parseFloat(formData.total_amount) }
        });
      }

      let paymentData = null;
      if (versementAmount > 0) {
        const { data: pData, error: payErr } = await supabase
          .from('supply_payments')
          .insert([{
            supply_id: supplyId,
            school_id: user.school_id,
            campus_id: user.campus_id || currentCampusId || null,
            amount: versementAmount,
            payment_date: formData.payment_date
          }])
          .select().single();
        if (payErr) throw payErr;
        paymentData = pData;

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: 'CREATE',
          entity_type: 'payment',
          entity_id: pData.id,
          details: { type: 'supply_payment', amount: versementAmount, supply_id: supplyId, student_name: formatStudentName(selectedStudent.last_name, selectedStudent.first_name).fullName }
        });
      }

      if (paymentData) {
        setPrintJob({
          payment: paymentData,
          student: selectedStudent,
          description: formData.description,
          total_pack: parseFloat(formData.total_amount),
          previous_paid: formData.paid_amount_existing,
          current_paid: versementAmount
        });
      }

      setShowModal(false);
      resetSaleForm();
      emitFinanceDataUpdated(user.school_id);
      fetchData();
      toast.success("Transaction enregistrée.");
    } catch (err: any) {
      toast.error("Erreur transaction: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetSaleForm = () => {
    setModalClassId('');
    setSelectedStudent(null);
    setExistingSupply(null);
    setFormData({ catalog_item_id: '', description: '', total_amount: '', payment_amount: '', payment_date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], paid_amount_existing: 0 });
  };

  const handleMigrateCatalog = async () => {
    if (!migrateSourceId || !selectedYearId) return;
    
    setIsMigrating(true);
    const sourceId = migrateSourceId;
    try {
      const { data: sourceItems } = await supabase
        .from('supply_catalog')
        .select('*')
        .eq('school_id', user.school_id)
        .eq('academic_year_id', sourceId);

      if (!sourceItems || sourceItems.length === 0) {
        throw new Error("Aucun article trouvé dans le catalogue source.");
      }

      const newItems = sourceItems.map(item => ({
        school_id: user.school_id,
        academic_year_id: selectedYearId,
        label: item.label,
        unit_price: item.unit_price,
        category: item.category
      }));

      const { error } = await supabase.from('supply_catalog').insert(newItems);
      if (error) throw error;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'settings',
        details: { type: 'migrate_supply_catalog', count: newItems.length, source_year: sourceId, target_year: selectedYearId }
      });

      fetchData();
      setShowMigrateModal(false);
      setMigrateSourceId('');
      toast.success("Catalogue migré avec succès.");
    } catch (err: any) {
      console.error("Erreur migration catalogue : " + err.message);
      toast.error("Erreur migration catalogue : " + err.message);
    } finally {
      setIsMigrating(false);
    }
  };

  const performDelete = async () => {
    if (!deleteId) return;
    const table = deleteType === 'record' ? 'school_supplies' : 'supply_catalog';
    
    let error;

    // 1. Restock items & clean payment history if a sale is cancelled/returned
    if (deleteType === 'record') {
      try {
        let itemsToRestock: any[] = [];
        let supplyIdsToDelete: string[] = [];

        if (deleteId.startsWith('POS-')) {
          const { data: saleItems } = await supabase
            .from('school_supplies')
            .select('id, catalog_item_id, quantity')
            .eq('transaction_id', deleteId)
            .eq('school_id', user.school_id);
          if (saleItems) {
            itemsToRestock = saleItems;
            supplyIdsToDelete = saleItems.map(s => s.id);
          }
        } else {
          const { data: saleItem } = await supabase
            .from('school_supplies')
            .select('id, catalog_item_id, quantity')
            .eq('id', deleteId)
            .eq('school_id', user.school_id)
            .single();
          if (saleItem) {
            itemsToRestock = [saleItem];
            supplyIdsToDelete = [saleItem.id];
          }
        }

        // Apply restock to catalog
        for (const item of itemsToRestock) {
          if (item.catalog_item_id) {
             const catalogItem = catalog.find(c => c.id === item.catalog_item_id);
             if (catalogItem && catalogItem.stock_quantity !== undefined) {
               const restoredQuantity = item.quantity || 1;
               const newStock = (catalogItem.stock_quantity || 0) + restoredQuantity;
               await supabase.from('supply_catalog').update({ stock_quantity: newStock }).eq('id', item.catalog_item_id);
             }
          }
        }

        // Clean up associated payment entries in supply_payments to correct student balances
        if (supplyIdsToDelete.length > 0) {
          await supabase.from('supply_payments').delete().in('supply_id', supplyIdsToDelete).eq('school_id', user.school_id);
        }
      } catch (e) {
        console.error('Erreur lors du restockage et nettoyage des paiements:', e);
      }
    }

    if (deleteType === 'record' && deleteId.startsWith('POS-')) {
      const res = await supabase.from(table).delete().eq('transaction_id', deleteId).eq('school_id', user.school_id);
      error = res.error;
    } else {
      const res = await supabase.from(table).delete().eq('id', deleteId).eq('school_id', user.school_id);
      error = res.error;
    }

    if (!error) {
      if (!isSiegeActive) {
        toast.warning(`Alerte Traçabilité : Annulation/Suppression d'une ressource d'économat par l'annexe locale "${campuses?.find(c => c.id === currentCampusId)?.name || 'locale'}" signalée au Siège Social.`);
      }
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: deleteType === 'record' ? 'payment' : 'settings',
        entity_id: deleteId,
        details: { 
          type: deleteType === 'record' ? 'school_supplies_record' : 'supply_catalog',
          is_local_deviation: !isSiegeActive,
          campus_id: currentCampusId,
          campus_name: campuses?.find(c => c.id === currentCampusId)?.name,
          deviation_alert: !isSiegeActive ? "SUPPRESSION LOCALE DE RESSOURCE" : undefined
        }
      });
      if (deleteType === 'record') {
        emitFinanceDataUpdated(user.school_id);
      }
      fetchData();
      if (deleteType === 'record') {
        toast.success("✅ Vente annulée : articles réintégrés en stock & solde financier élève corrigé avec succès !");
      } else {
        toast.success("Suppression du catalogue réussie.");
      }
    }
    else toast.error("Impossible de supprimer : Cet élément est déjà lié à des ventes.");
    setDeleteId(null);
  };

  const filteredRecords = records.filter(r => {
    const matchesSearch = formatStudentName(r.student?.last_name, r.student?.first_name).fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (r.transaction_id && r.transaction_id.toLowerCase().includes(searchTerm.toLowerCase()));

    let matchesDate = true;
    if (r.created_at) {
      const recordDate = r.created_at.split('T')[0];
      if (dateFilterFrom && recordDate < dateFilterFrom) matchesDate = false;
      if (dateFilterTo && recordDate > dateFilterTo) matchesDate = false;
    } else if (r.payments && r.payments.length > 0) {
      // Pour les transactions enregistrées différemment (supply_payments fallback)
      const maxPaymentDate = r.payments.reduce((max: string, p: any) => p.payment_date > max ? p.payment_date : max, '1970-01-01');
      if (dateFilterFrom && maxPaymentDate < dateFilterFrom) matchesDate = false;
      if (dateFilterTo && maxPaymentDate > dateFilterTo) matchesDate = false;
    }

    return matchesSearch && matchesDate;
  });

  const groupedRecords = useMemo(() => {
    const groups: Record<string, any> = {};
    
    filteredRecords.forEach(r => {
      const key = r.transaction_id || `legacy-${r.id}`;
      if (!groups[key]) {
        groups[key] = {
          transaction_id: r.transaction_id || 'Vente Individuelle',
          group_key: key,
          student: r.student,
          created_at: r.created_at,
          items: [],
          total_amount: 0,
          paid_amount: 0,
          isLegacy: !r.transaction_id
        };
      }
      groups[key].items.push(r);
      groups[key].total_amount += r.total_amount;
      groups[key].paid_amount += r.paid_amount || 0;
    });

    return Object.values(groups).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [filteredRecords]);

  // Filtrage par statut de paiement pour le tableau des transactions
  const filteredGroupedRecords = useMemo(() => {
    return groupedRecords.filter(group => {
      const balance = group.total_amount - group.paid_amount;
      if (statusFilter === 'paid') return balance <= 0;
      if (statusFilter === 'unpaid') return balance > 0;
      return true;
    });
  }, [groupedRecords, statusFilter]);

  // Pagination pour les transactions (données volumineuses)
  const [salesPage, setSalesPage] = useState(1);
  const [salesPerPage, setSalesPerPage] = useState(25);

  useEffect(() => {
    setSalesPage(1);
  }, [searchTerm, dateFilterFrom, dateFilterTo, statusFilter, salesPerPage]);

  const totalSalesPages = Math.max(1, Math.ceil(filteredGroupedRecords.length / salesPerPage));
  const safeSalesPage = Math.min(salesPage, totalSalesPages);

  const paginatedGroupedRecords = useMemo(() => {
    const start = (safeSalesPage - 1) * salesPerPage;
    return filteredGroupedRecords.slice(start, start + salesPerPage);
  }, [filteredGroupedRecords, safeSalesPage, salesPerPage]);

  const displayedStats = useMemo(() => {
    return {
      totalVendu: groupedRecords.reduce((acc, g) => acc + g.total_amount, 0),
      totalEncaisse: groupedRecords.reduce((acc, g) => acc + g.paid_amount, 0),
      countTransactions: groupedRecords.length
    };
  }, [groupedRecords]);

  const selectedYearObj = useMemo(
    () => academicYears.find((y: any) => y.id === selectedYearId) || null,
    [academicYears, selectedYearId]
  );

  // Statistiques d'inventaire strictement mutuellement exclusives (Services exclus des ruptures)
  const inventoryStats = useMemo(() => {
    const isService = (i: CatalogItem) => i.category === 'Service';
    const physicalItems = catalog.filter(i => !isService(i));
    const serviceItems = catalog.filter(isService);
    const outOfStockItems = physicalItems.filter(i => (i.stock_quantity || 0) <= 0);
    const lowStockItems = physicalItems.filter(
      i => (i.stock_quantity || 0) > 0 && (i.stock_quantity || 0) <= (i.low_stock_threshold || 5)
    );
    const inStockItems = physicalItems.filter(
      i => (i.stock_quantity || 0) > (i.low_stock_threshold || 5)
    );
    const totalUnitsInStock = physicalItems.reduce((acc, i) => acc + (i.stock_quantity || 0), 0);
    const totalValue = physicalItems.reduce((acc, i) => acc + ((i.stock_quantity || 0) * (i.unit_price || 0)), 0);
    const totalEstimatedCost = physicalItems.reduce((acc, i) => {
      const lastInfo = getLastPurchaseInfo(i.id);
      const buyCost = lastInfo?.unitCost || (i.unit_price ? i.unit_price * 0.6 : 0);
      return acc + ((i.stock_quantity || 0) * buyCost);
    }, 0);
    const totalPotentialMargin = Math.max(0, totalValue - totalEstimatedCost);

    return {
      physicalItems,
      serviceItems,
      outOfStockItems,
      lowStockItems,
      inStockItems,
      alertCount: outOfStockItems.length + lowStockItems.length,
      totalUnitsInStock,
      totalValue,
      totalPotentialMargin
    };
  }, [catalog, getLastPurchaseInfo]);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (key: string) => {
    setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const getDisciplineName = useCallback((className: string) => {
    let name = className.replace(
      /\s*(I|II|III|IV|V|VI|\d+|Année \d+|Niveau \d+|Niveau [IVX]+|\(L\d+\)|Licence \d+|Master \d+)\s*$/i,
      "",
    );
    name = name.replace(/^(licence|master|dipl[ôo]me|certificat)\s*(en|de)?\s*/i, "");
    return name.trim() || className;
  }, []);

  const disciplinesList = useMemo(() => {
    const uniqueNames = new Set<string>();
    classes.forEach(c => {
      if (c.name) {
        if (school?.school_type === 'CLASSIC') {
          uniqueNames.add(c.name.trim());
        } else {
          uniqueNames.add(getDisciplineName(c.name));
        }
      }
    });
    return Array.from(uniqueNames).sort();
  }, [classes, getDisciplineName, school?.school_type]);

  const [isGeneratingRecs, setIsGeneratingRecs] = useState(false);

  const handleGenerateRecs = async () => {
    if (selectedDisciplineFilter === 'Tous' || !user?.school_id) return;
    setIsGeneratingRecs(true);
    try {
      const recommendations = [
        {
          school_id: user.school_id,
          academic_year_id: selectedYearId || null,
          campus_id: user.campus_id || currentCampusId || null,
          label: `Uniforme Réglementaire - ${selectedDisciplineFilter}`,
          category: 'Uniforme',
          unit_price: 2500,
          currency: 'HTG',
          planned_exchange_rate: 132.50,
          stock_quantity: 50,
          low_stock_threshold: 5,
          discipline_name: selectedDisciplineFilter
        },
        {
          school_id: user.school_id,
          academic_year_id: selectedYearId || null,
          campus_id: user.campus_id || currentCampusId || null,
          label: `Manuel d'Étude & Syllabus - ${selectedDisciplineFilter}`,
          category: 'Manuel',
          unit_price: 3500,
          currency: 'HTG',
          planned_exchange_rate: 132.50,
          stock_quantity: 40,
          low_stock_threshold: 5,
          discipline_name: selectedDisciplineFilter
        },
        {
          school_id: user.school_id,
          academic_year_id: selectedYearId || null,
          campus_id: user.campus_id || currentCampusId || null,
          label: `Trousse de Fournitures Spécifiques - ${selectedDisciplineFilter}`,
          category: 'Fourniture',
          unit_price: 1500,
          currency: 'HTG',
          planned_exchange_rate: 132.50,
          stock_quantity: 60,
          low_stock_threshold: 5,
          discipline_name: selectedDisciplineFilter
        },
        {
          school_id: user.school_id,
          academic_year_id: selectedYearId || null,
          campus_id: user.campus_id || currentCampusId || null,
          label: `Frais d'Atelier, TP & Labo - ${selectedDisciplineFilter}`,
          category: 'Service',
          unit_price: 5000,
          currency: 'HTG',
          planned_exchange_rate: 132.50,
          stock_quantity: 9999,
          low_stock_threshold: 0,
          discipline_name: selectedDisciplineFilter
        }
      ];

      const { error } = await supabase.from('supply_catalog').insert(recommendations);
      if (error) throw error;

      toast.success(`4 articles recommandés ont été générés pour la ${terminology.class.toLowerCase()} "${selectedDisciplineFilter}" !`);
      fetchData();
    } catch (err: any) {
      console.error("Error generating recommendations:", err);
      toast.error("Impossible de générer les recommandations : " + err.message);
    } finally {
      setIsGeneratingRecs(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    return catalog.filter(i => 
      (activeCatalogCat === 'Tous' || i.category === activeCatalogCat) &&
      (selectedDisciplineFilter === 'Tous' || !i.discipline_name || i.discipline_name === 'Toutes' || i.discipline_name === selectedDisciplineFilter) &&
      (i.label.toLowerCase().includes(catalogSearchTerm.toLowerCase()) || 
       i.category.toLowerCase().includes(catalogSearchTerm.toLowerCase()) ||
       (i.discipline_name && i.discipline_name.toLowerCase().includes(catalogSearchTerm.toLowerCase())))
    );
  }, [catalog, activeCatalogCat, selectedDisciplineFilter, catalogSearchTerm]);

  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogPerPage, setCatalogPerPage] = useState(24);

  useEffect(() => {
    setCatalogPage(1);
  }, [activeCatalogCat, selectedDisciplineFilter, catalogSearchTerm, catalogPerPage]);

  const totalCatalogPages = Math.max(1, Math.ceil(filteredCatalog.length / catalogPerPage));
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);

  const paginatedCatalog = useMemo(() => {
    const start = (safeCatalogPage - 1) * catalogPerPage;
    return filteredCatalog.slice(start, start + catalogPerPage);
  }, [filteredCatalog, safeCatalogPage, catalogPerPage]);

  const deferredDeliveries = useMemo(() => {
    return records.filter(r => 
      r.description && (
        r.description.toLowerCase().includes('livraison différée') ||
        r.description.toLowerCase().includes('attente fournisseur') ||
        r.description.toLowerCase().includes('differee')
      ) && !r.description.includes('[LIVRÉ À L\'ÉLÈVE]')
    );
  }, [records]);

  const handleMarkDelivered = async (record: any) => {
    try {
      const updatedDescription = record.description
        .replace(/\[Livraison Différée - Attente Fournisseur\]/gi, '[LIVRÉ À L\'ÉLÈVE]')
        .replace(/\[Livraison Différée\]/gi, '[LIVRÉ À L\'ÉLÈVE]')
        .trim() + ' [LIVRÉ À L\'ÉLÈVE]';

      // 1. Mark supply record as delivered
      const { error } = await supabase
        .from('school_supplies')
        .update({ description: updatedDescription })
        .eq('id', record.id);

      if (error) throw error;

      // 2. Decrement physical stock from catalog upon actual handover to student
      const qtyToDeduct = Number(record.quantity || 1);
      const catItem = catalog.find(c => 
        (record.catalog_item_id && c.id === record.catalog_item_id) || 
        (c.label && record.description && record.description.toLowerCase().includes(c.label.toLowerCase()))
      );

      let stockSummary = "";
      if (catItem) {
        const currentStock = Number(catItem.stock_quantity ?? 0);
        const newStock = Math.max(0, Math.round((currentStock - qtyToDeduct) * 100) / 100);

        const { error: stockErr } = await supabase
          .from('supply_catalog')
          .update({ stock_quantity: newStock })
          .eq('id', catItem.id)
          .eq('school_id', user.school_id);

        if (stockErr) {
          console.error("Erreur décrémentation stock livraison:", stockErr);
        } else {
          stockSummary = ` Stock décrémenté (${currentStock} ➔ ${newStock}).`;
        }
      }

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'supply',
        entity_id: record.id,
        details: { type: 'mark_delivered', previous: record.description, new: updatedDescription, qty: qtyToDeduct }
      });

      toast.success(`✅ Article marqué comme DÉLIVRÉ à l'élève !${stockSummary}`);
      fetchData();
    } catch (err: any) {
      toast.error("Erreur mise à jour livraison : " + err.message);
    }
  };

  const renderInventoryView = () => {
    const {
      serviceItems,
      outOfStockItems,
      lowStockItems,
      inStockItems,
      totalUnitsInStock,
      totalValue,
      totalPotentialMargin
    } = inventoryStats;

    let filteredInventory = catalog;
    
    // Filter by category
    if (inventoryCategoryFilter !== 'Tous') {
      filteredInventory = filteredInventory.filter(i => i.category === inventoryCategoryFilter);
    }

    // Filter by stock status (Services exclus des alertes de stock physique)
    if (inventoryFilter === 'low') {
      filteredInventory = filteredInventory.filter(
        i => i.category !== 'Service' && (i.stock_quantity || 0) > 0 && (i.stock_quantity || 0) <= (i.low_stock_threshold || 5)
      );
    } else if (inventoryFilter === 'out') {
      filteredInventory = filteredInventory.filter(i => i.category !== 'Service' && (i.stock_quantity || 0) <= 0);
    } else if (inventoryFilter === 'ok') {
      filteredInventory = filteredInventory.filter(i => i.category !== 'Service' && (i.stock_quantity || 0) > (i.low_stock_threshold || 5));
    }

    if (inventorySearch) {
      const q = inventorySearch.toLowerCase();
      filteredInventory = filteredInventory.filter(i => 
        i.label.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.discipline_name && i.discipline_name.toLowerCase().includes(q))
      );
    }
    
    // Pagination de l'inventaire
    const totalInventoryPages = Math.max(1, Math.ceil(filteredInventory.length / inventoryPerPage));
    const safeInventoryPage = Math.min(inventoryPage, totalInventoryPages);
    const paginatedInventory = filteredInventory.slice(
      (safeInventoryPage - 1) * inventoryPerPage,
      safeInventoryPage * inventoryPerPage
    );

    // Filter purchase history by selected supplier
    const filteredHistory = purchaseHistory.filter(p => {
      if (supplierHistoryFilter === 'Tous') return true;
      return p.description && p.description.toLowerCase().includes(supplierHistoryFilter.toLowerCase());
    });
    const totalSupplierExpense = filteredHistory.reduce((acc, p) => acc + (p.amount || 0), 0);

    return (
      <div className="space-y-3 animate-in fade-in duration-300">

        {/* KPI CARDS COMPACTES & ÉPURÉES */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
          <div 
            onClick={() => { setInventoryFilter('all'); setInventoryCategoryFilter('Tous'); }}
            className={`p-3 sm:p-3.5 rounded-xl bg-white border transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0 ${inventoryFilter === 'all' && inventoryCategoryFilter === 'Tous' ? 'border-slate-900 ring-2 ring-slate-900/10 shadow-xs' : 'border-slate-200/80 hover:border-slate-300'}`}
          >
            <div className="min-w-0">
              <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider leading-none mb-1 truncate">Articles</p>
              <p className="text-lg sm:text-xl font-black text-slate-900 tabular-nums leading-tight">
                {catalog.length} <span className="text-[10px] font-semibold text-slate-400">réf.</span>
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 font-medium truncate">
                {totalUnitsInStock.toLocaleString()} en stock{serviceItems.length > 0 ? ` · ${serviceItems.length} serv.` : ''}
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Package size={17} />
            </div>
          </div>

          <div 
            onClick={() => setInventoryFilter('low')}
            className={`p-3 sm:p-3.5 rounded-xl bg-white border border-l-[3px] border-l-amber-500 transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0 ${inventoryFilter === 'low' ? 'border-amber-500 ring-2 ring-amber-500/10 shadow-xs' : 'border-slate-200/80 hover:border-amber-300'}`}
          >
            <div className="min-w-0">
              <p className="text-[9.5px] font-bold text-amber-600 uppercase tracking-wider leading-none mb-1 truncate">Stock Bas</p>
              <p className="text-lg sm:text-xl font-black text-amber-600 tabular-nums leading-tight">
                {lowStockItems.length} <span className="text-[10px] font-semibold text-amber-600/70">sous seuil</span>
              </p>
              <p className="text-[10px] text-amber-700/80 mt-0.5 font-medium truncate">À réapprovisionner</p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <AlertCircle size={17} />
            </div>
          </div>

          <div 
            onClick={() => setInventoryFilter('out')}
            className={`p-3 sm:p-3.5 rounded-xl bg-white border border-l-[3px] border-l-rose-500 transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0 ${inventoryFilter === 'out' ? 'border-rose-500 ring-2 ring-rose-500/10 shadow-xs' : 'border-slate-200/80 hover:border-rose-300'}`}
          >
            <div className="min-w-0">
              <p className="text-[9.5px] font-bold text-rose-600 uppercase tracking-wider leading-none mb-1 truncate">Ruptures</p>
              <p className="text-lg sm:text-xl font-black text-rose-600 tabular-nums leading-tight">
                {outOfStockItems.length} <span className="text-[10px] font-semibold text-rose-600/70">à zéro</span>
              </p>
              <p className="text-[10px] text-rose-700/80 mt-0.5 font-medium truncate">{deferredDeliveries.length} différée(s)</p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Archive size={17} />
            </div>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-white border border-slate-200/80 border-l-[3px] border-l-emerald-500 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <p className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider leading-none mb-1 truncate">Valeur Stock</p>
              <p className="text-lg sm:text-xl font-black text-slate-900 tabular-nums leading-tight truncate">
                {totalValue.toLocaleString()} <span className="text-[10px] font-semibold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] text-emerald-600 mt-0.5 font-semibold tabular-nums truncate">
                +{totalPotentialMargin.toLocaleString()} HTG marge
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <DollarSign size={17} />
            </div>
          </div>
        </div>

        {/* SUB-TABS COMPACTS */}
        <div className="bg-white p-1.5 sm:p-2 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl w-full md:w-auto overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setInventorySubTab('stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                inventorySubTab === 'stock'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Package size={14} />
              <span>État des Stocks</span>
              <span className={`px-1.5 py-0.2 rounded-md text-[10px] tabular-nums ${inventorySubTab === 'stock' ? 'bg-indigo-500 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {catalog.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setInventorySubTab('purchases')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                inventorySubTab === 'purchases'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Truck size={14} />
              <span>Journal Achats</span>
              <span className={`px-1.5 py-0.2 rounded-md text-[10px] tabular-nums ${inventorySubTab === 'purchases' ? 'bg-indigo-500 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {purchaseHistory.length}
              </span>
            </button>

            {deferredDeliveries.length > 0 && (
              <button
                type="button"
                onClick={() => setInventorySubTab('deliveries')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  inventorySubTab === 'deliveries'
                    ? 'bg-amber-500 text-slate-950 shadow-2xs'
                    : 'text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100'
                }`}
              >
                <Clock size={14} />
                <span>Livraisons Différées</span>
                <span className="px-1.5 py-0.2 rounded-md text-[10px] bg-amber-950 text-white tabular-nums font-bold">
                  {deferredDeliveries.length}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setInventorySubTab('combined')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                inventorySubTab === 'combined'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <LayoutGrid size={14} />
              <span>Vue Mixte</span>
            </button>
          </div>

          <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
            <div className="w-44">
              <AcademicSessionPill
                academicYears={academicYears}
                selectedYearId={selectedYearId}
                onSelectYear={(yearId) => setSelectedYearId(yearId)}
                size="sm"
                colorScheme="slate"
              />
            </div>
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setInventoryViewMode('table')}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${inventoryViewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-400 hover:text-slate-700'}`}
                title="Tableau"
              >
                <ListFilter size={14} />
              </button>
              <button
                type="button"
                onClick={() => setInventoryViewMode('grid')}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${inventoryViewMode === 'grid' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-400 hover:text-slate-700'}`}
                title="Grille"
              >
                <LayoutGrid size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* TAB 1: ÉTAT ACTUEL DES STOCKS & TARIFS */}
        {(inventorySubTab === 'stock' || inventorySubTab === 'combined') && (
          <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
            
            {/* TOOLBAR COMPACTE */}
            <div className="p-2.5 sm:p-3 border-b border-slate-100 bg-slate-50/60 space-y-2">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Rechercher un matériel..."
                    className="pl-8 pr-7 h-8.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:border-indigo-600 w-full"
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                  />
                  {inventorySearch && (
                    <button type="button" onClick={() => setInventorySearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* FILTRES STATUTS */}
                <div className="flex items-center bg-slate-200/70 p-0.5 rounded-xl text-[11px] font-semibold overflow-x-auto no-scrollbar shrink-0">
                  <button
                    type="button"
                    onClick={() => setInventoryFilter('all')}
                    className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap cursor-pointer ${inventoryFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    Tous ({catalog.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInventoryFilter('ok')}
                    className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap cursor-pointer ${inventoryFilter === 'ok' ? 'bg-emerald-600 text-white font-bold shadow-2xs' : 'text-emerald-800 hover:text-emerald-950'}`}
                  >
                    En Stock ({inStockItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInventoryFilter('low')}
                    className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap cursor-pointer ${inventoryFilter === 'low' ? 'bg-amber-500 text-slate-950 font-bold shadow-2xs' : 'text-amber-800 hover:text-amber-950'}`}
                  >
                    Stock Bas ({lowStockItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInventoryFilter('out')}
                    className={`px-2.5 py-1 rounded-lg transition-all whitespace-nowrap cursor-pointer ${inventoryFilter === 'out' ? 'bg-rose-600 text-white font-bold shadow-2xs' : 'text-rose-800 hover:text-rose-950'}`}
                  >
                    Rupture ({outOfStockItems.length})
                  </button>
                </div>
              </div>

              {/* CATÉGORIES CHIPS */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] no-scrollbar">
                <button
                  type="button"
                  onClick={() => setInventoryCategoryFilter('Tous')}
                  className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    inventoryCategoryFilter === 'Tous'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>Tous</span>
                  <span className={`px-1.5 py-0.2 rounded text-[10px] tabular-nums ${inventoryCategoryFilter === 'Tous' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {catalog.length}
                  </span>
                </button>

                {CATEGORIES.map(cat => {
                  const countInCat = catalog.filter(i => i.category === cat).length;
                  if (countInCat === 0 && !['Uniforme', 'Manuel', 'Fourniture', 'Service'].includes(cat)) return null;

                  return (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => setInventoryCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                        inventoryCategoryFilter === cat
                          ? 'bg-indigo-600 text-white font-bold shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {cat === 'Uniforme' && <Shirt size={12} />}
                      {cat === 'Manuel' && <BookOpen size={12} />}
                      {cat === 'Fourniture' && <PenTool size={12} />}
                      {cat === 'Laboratoire & Sciences' && <FlaskConical size={12} />}
                      {cat === 'Informatique & Tech' && <Laptop size={12} />}
                      {cat === 'Mobilier & Entretien' && <Armchair size={12} />}
                      {cat === 'Sport & Loisirs' && <Trophy size={12} />}
                      <span>{cat}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[10px] tabular-nums ${inventoryCategoryFilter === cat ? 'bg-indigo-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        {countInCat}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* VUE TABLEAU COMPACTE (ZÉRO DÉBORDEMENT) */}
            {inventoryViewMode === 'table' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-[10px] font-bold text-slate-200 uppercase tracking-wider">
                      <th className="px-3 py-2.5">Matériel</th>
                      <th className="px-2.5 py-2.5 whitespace-nowrap">Fournisseur</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Achat</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Vente</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Marge</th>
                      <th className="px-2.5 py-2.5 text-center whitespace-nowrap">Stock</th>
                      <th className="px-2.5 py-2.5 text-center whitespace-nowrap">Statut</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedInventory.map((item) => {
                      const isService = item.category === 'Service';
                      const isOut = !isService && (item.stock_quantity || 0) <= 0;
                      const isLow = !isService && !isOut && item.stock_quantity !== undefined && item.stock_quantity <= (item.low_stock_threshold || 5);
                      const lastInfo = getLastPurchaseInfo(item.id);
                      const buyCost = lastInfo?.unitCost || 0;
                      const sellPrice = item.unit_price || 0;
                      const margin = sellPrice - buyCost;
                      const marginPct = buyCost > 0 ? ((margin / buyCost) * 100).toFixed(1) : '0';
                      const stockQty = item.stock_quantity ?? 0;
                      const threshold = item.low_stock_threshold || 5;
                      const stockRatio = threshold > 0 ? Math.min(100, Math.round((stockQty / (threshold * 2)) * 100)) : 100;

                      return (
                        <tr key={item.id} className="hover:bg-indigo-50/25 transition-colors">
                          <td className="px-3 py-2.5 max-w-[240px]">
                            <div className="font-bold text-slate-900 text-xs leading-snug line-clamp-2" title={item.label}>
                              {item.label}
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickUnitItem(item);
                                  setQuickUnitValue(getItemUnitMeasure(item));
                                }}
                                className="text-[9.5px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-1.5 py-0.2 rounded border border-indigo-200/80 transition-colors inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                                title={`Unité : ${getItemUnitMeasure(item)}`}
                              >
                                <span>{getItemUnitMeasure(item)}</span>
                                <Edit2 size={8} className="opacity-60" />
                              </button>
                              <span className="text-[9.5px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200/70 whitespace-nowrap">
                                {item.category}
                              </span>
                              {getItemCleanDiscipline(item) && (
                                <span className="text-[9.5px] font-medium text-indigo-600 bg-indigo-50/70 px-1.5 py-0.2 rounded border border-indigo-100 truncate max-w-[120px]">
                                  {getItemCleanDiscipline(item)}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-2.5 py-2.5 whitespace-nowrap">
                            {lastInfo?.supplier ? (
                              <div>
                                <div className="font-semibold text-slate-800 text-[11px] flex items-center gap-1 max-w-[140px] truncate" title={lastInfo.supplier}>
                                  <Truck size={11} className="text-slate-400 shrink-0" />
                                  <span className="truncate">{lastInfo.supplier}</span>
                                </div>
                                <div className="text-[9.5px] text-slate-400">
                                  {new Date(lastInfo.date).toLocaleDateString('fr-FR')}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic text-[10.5px]">—</span>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                            {buyCost > 0 ? (
                              <span className="text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 text-[11px] font-bold inline-block">
                                {buyCost.toLocaleString()} G
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10.5px]">—</span>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                            <div className="inline-flex items-center justify-end gap-1">
                              <span className="text-slate-900 font-black text-xs">
                                {sellPrice.toLocaleString()} G
                              </span>
                              {canEditPrices ? (
                                <button
                                  type="button"
                                  onClick={() => setEditingPriceItem({
                                    id: item.id,
                                    label: item.label,
                                    current_price: sellPrice,
                                    new_price: sellPrice.toString()
                                  })}
                                  className="p-1 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-md transition-colors cursor-pointer"
                                  title="Modifier le prix de vente"
                                >
                                  <Edit2 size={12} />
                                </button>
                              ) : (
                                <span title="Tarif verrouillé" className="text-slate-300">
                                  <Lock size={11} />
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-2.5 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                            {buyCost > 0 && !isService ? (
                              <div>
                                <div className={`text-[11px] font-black ${margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {margin >= 0 ? '+' : ''}{margin.toLocaleString()} G
                                </div>
                                <div className={`text-[9.5px] font-semibold ${margin >= 0 ? 'text-emerald-700/80' : 'text-rose-700/80'}`}>
                                  {marginPct}%
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 text-[10.5px]">—</span>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap min-w-[105px]">
                            {isService ? (
                              <span className="text-[10px] font-semibold text-indigo-600">Illimité</span>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                                  <span className={`font-black ${isOut ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-slate-900'}`}>
                                    {formatQuantityWithUnit(stockQty, getItemUnitMeasure(item))}
                                  </span>
                                  <span className="text-[9.5px] text-slate-400 font-sans font-semibold">
                                    Min:{threshold}
                                  </span>
                                </div>
                                <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                  <div 
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      isOut ? 'bg-rose-500' :
                                      isLow ? 'bg-amber-500' :
                                      'bg-emerald-500'
                                    }`}
                                    style={{ width: `${isOut ? 4 : Math.max(8, stockRatio)}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            {isService ? (
                              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md text-[9.5px] font-black uppercase inline-flex items-center gap-1 border border-indigo-200/80">
                                Service
                              </span>
                            ) : isOut ? (
                              <span className="px-2 py-0.5 bg-rose-50 text-rose-700 rounded-md text-[9.5px] font-black uppercase inline-flex items-center gap-1 border border-rose-200">
                                <Archive size={10} /> Rupture
                              </span>
                            ) : isLow ? (
                              <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md text-[9.5px] font-black uppercase inline-flex items-center gap-1 border border-amber-200">
                                <AlertCircle size={10} /> Bas
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-md text-[9.5px] font-black uppercase inline-flex items-center gap-1 border border-emerald-200">
                                <CheckCircle2 size={10} /> OK
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {!isService && (
                                <button 
                                  type="button"
                                  onClick={() => handleQuickRestock(item)}
                                  className="px-2 py-1 text-[10.5px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-all border border-indigo-200 inline-flex items-center gap-1 active:scale-95 cursor-pointer"
                                  title="Réapprovisionner"
                                >
                                  <Plus size={12} />
                                  <span>Achat</span>
                                </button>
                              )}

                              <button 
                                type="button"
                                onClick={() => setAdjustingStockItem(item)}
                                className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-all border border-slate-200 inline-flex items-center justify-center active:scale-95 cursor-pointer"
                                title="Ajuster le stock physique"
                              >
                                <ClipboardCheck size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredInventory.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-6 py-12 text-center text-slate-400 text-xs font-bold">
                          Aucun matériel correspondant aux filtres sélectionnés.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              /* VUE GRILLE DE CARTES COMPACTE */
              <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {paginatedInventory.map(item => {
                  const isService = item.category === 'Service';
                  const isOut = !isService && (item.stock_quantity || 0) <= 0;
                  const isLow = !isService && !isOut && item.stock_quantity !== undefined && item.stock_quantity <= (item.low_stock_threshold || 5);
                  const lastInfo = getLastPurchaseInfo(item.id);
                  const buyCost = lastInfo?.unitCost || 0;
                  const sellPrice = item.unit_price || 0;
                  const margin = sellPrice - buyCost;
                  const stockQty = item.stock_quantity ?? 0;

                  return (
                    <div 
                      key={item.id}
                      className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-bold text-[9.5px] uppercase border border-slate-200">
                            {item.category}
                          </span>
                          {isService ? (
                            <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md text-[9.5px] font-black uppercase border border-indigo-200">
                              Service
                            </span>
                          ) : isOut ? (
                            <span className="px-2 py-0.5 bg-rose-50 text-rose-700 rounded-md text-[9.5px] font-black uppercase border border-rose-200">
                              Rupture
                            </span>
                          ) : isLow ? (
                            <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md text-[9.5px] font-black uppercase border border-amber-200">
                              Stock Bas
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-md text-[9.5px] font-black uppercase border border-emerald-200">
                              En Stock
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h5 className="font-bold text-slate-900 text-[13px] leading-snug">
                            {item.label}
                          </h5>
                          <button
                            type="button"
                            onClick={() => {
                              setQuickUnitItem(item);
                              setQuickUnitValue(getItemUnitMeasure(item));
                            }}
                            className="text-[9.5px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-1.5 py-0.2 rounded border border-indigo-200 transition-colors inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <span>{getItemUnitMeasure(item)}</span>
                            <Edit2 size={8} className="opacity-60" />
                          </button>
                        </div>
                        {getItemCleanDiscipline(item) && (
                          <p className="text-[10.5px] font-semibold text-indigo-600">
                            {getItemCleanDiscipline(item)}
                          </p>
                        )}
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium">Prix Vente</span>
                          <span className="font-black font-mono text-slate-900 tabular-nums">{sellPrice.toLocaleString()} HTG</span>
                        </div>
                        {!isService && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Stock</span>
                            <span className={`font-black font-mono text-xs tabular-nums ${isOut ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-slate-900'}`}>
                              {formatQuantityWithUnit(stockQty, getItemUnitMeasure(item))}
                            </span>
                          </div>
                        )}
                        {buyCost > 0 && !isService && (
                          <div className="flex items-center justify-between pt-1 border-t border-slate-200/60">
                            <span className="text-slate-500 font-medium">Marge</span>
                            <span className={`font-bold font-mono tabular-nums ${margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {margin >= 0 ? '+' : ''}{margin.toLocaleString()} HTG
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!isService && (
                          <button
                            type="button"
                            onClick={() => handleQuickRestock(item)}
                            className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Plus size={13} />
                            <span>Achat</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setAdjustingStockItem(item)}
                          className={`${isService ? 'flex-1' : 'px-3'} py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all border border-slate-200 flex items-center justify-center gap-1 cursor-pointer`}
                          title="Ajuster"
                        >
                          <ClipboardCheck size={13} />
                          {isService && <span>Ajuster</span>}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pagination Stock & Inventaire */}
            {filteredInventory.length > 0 && (
              <TablePagination
                currentPage={safeInventoryPage}
                totalItems={filteredInventory.length}
                itemsPerPage={inventoryPerPage}
                onPageChange={(page) => setInventoryPage(page)}
                onItemsPerPageChange={(size) => setInventoryPerPage(size)}
                itemsPerPageOptions={[12, 25, 50, 100]}
                itemLabel="articles en stock"
              />
            )}
          </div>
        )}

        {/* TAB 2: JOURNAL D'ACHAT FOURNISSEURS */}
        {(inventorySubTab === 'purchases' || inventorySubTab === 'combined') && (
          <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
            <div className="p-2.5 sm:p-3 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-rose-50 text-rose-600 rounded-lg flex items-center justify-center border border-rose-100 shrink-0">
                  <Truck size={15} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-bold text-slate-900 text-sm">Journal des Achats</h4>
                  <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-md tabular-nums">
                    {filteredHistory.length}
                  </span>
                  {totalSupplierExpense > 0 && (
                    <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md font-mono tabular-nums whitespace-nowrap">
                      −{totalSupplierExpense.toLocaleString()} HTG
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full sm:w-56">
                <SelectPill
                  options={[
                    { value: 'Tous', label: 'Tous les Fournisseurs' },
                    ...knownSuppliers.map(s => ({ value: s, label: s }))
                  ]}
                  value={supplierHistoryFilter}
                  onChange={(val) => setSupplierHistoryFilter(val)}
                  icon={Truck}
                  variant="field"
                  size="xs"
                  colorScheme="rose"
                  className="w-full"
                  searchable={knownSuppliers.length > 5}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-[10px] font-bold text-slate-200 uppercase tracking-wider">
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Fournisseur</th>
                    <th className="px-3.5 py-2.5">Article &amp; Détail</th>
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Catégorie</th>
                    <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Décaissé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-400 text-xs font-bold">
                        <Archive size={28} className="mx-auto text-slate-200 mb-2" />
                        Aucun achat enregistré pour cette sélection.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((p) => {
                      const desc = String(p.description || '');
                      const match = desc.match(/Fournisseur:\s*([^.]+)/i);
                      const supplierName = match ? match[1].trim() : 'Fournisseur Général';
                      const cleanLabel = String(p.label || '')
                        .replace(/^(ACHAT|AJUSTEMENT)\s+STOCK\s*:\s*/i, '')
                        .trim();
                      const cleanDetail = desc
                        .replace(/Fournisseur:\s*[^.]+\.?\s*/i, '')
                        .trim();
                      const isAdjustment = /^AJUSTEMENT\s+STOCK/i.test(String(p.label || ''));

                      return (
                        <tr key={p.id} className="hover:bg-rose-50/20 transition-colors">
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="font-bold text-slate-800">
                              {new Date(p.expense_date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {p.id.slice(0, 8)}
                            </div>
                          </td>

                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-slate-100 text-slate-800 font-semibold text-[11px] rounded-md border border-slate-200 max-w-[180px] truncate" title={supplierName}>
                              <Truck size={11} className="text-slate-500 shrink-0" />
                              <span className="truncate">{supplierName}</span>
                            </span>
                          </td>

                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded border shrink-0 ${isAdjustment ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'}`}>
                                {isAdjustment ? 'Ajust.' : 'Achat'}
                              </span>
                              <span className="font-bold text-slate-900">{cleanLabel}</span>
                            </div>
                            {cleanDetail && (
                              <div className="text-[10.5px] font-medium text-slate-500 mt-0.5">{cleanDetail}</div>
                            )}
                          </td>

                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span className="px-2 py-0.5 bg-slate-100 text-slate-600 font-semibold text-[10px] rounded-md border border-slate-200 uppercase inline-block">
                              {p.category_legacy || 'Fournitures'}
                            </span>
                          </td>

                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap font-mono tabular-nums">
                            <span className="text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg font-black text-xs inline-block">
                              −{Number(p.amount || 0).toLocaleString()} HTG
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: LIVRAISONS DIFFÉRÉES ÉLÈVES */}
        {(inventorySubTab === 'deliveries' || (inventorySubTab === 'combined' && deferredDeliveries.length > 0)) && (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="p-2.5 sm:p-3 border-b border-slate-100 bg-amber-50/50 flex justify-between items-center gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 bg-amber-100 text-amber-700 rounded-lg flex items-center justify-center shrink-0">
                  <Clock size={14} />
                </div>
                <span className="font-bold text-slate-900 text-sm">Livraisons Différées</span>
                <span className="text-[11px] font-bold bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded-md tabular-nums">
                  {deferredDeliveries.length}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-[10px] font-bold text-slate-200 uppercase tracking-wider">
                    <th className="px-3.5 py-2.5 whitespace-nowrap">{terminology.student} &amp; {terminology.class}</th>
                    <th className="px-3.5 py-2.5">Article &amp; Réf.</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Qté</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Disponibilité</th>
                    <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {deferredDeliveries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-emerald-700 text-xs font-bold">
                        <ShieldCheck size={28} className="mx-auto text-emerald-500/70 mb-2" />
                        Aucune livraison différée en attente.
                      </td>
                    </tr>
                  ) : (
                    deferredDeliveries.map((rec) => {
                      const studentName = formatStudentName(rec.student?.last_name, rec.student?.first_name).fullName;
                      const className = rec.student?.class?.name || 'N/A';
                      const catItem = catalog.find(c => c.id === rec.catalog_item_id);
                      const availableStock = Number(catItem?.stock_quantity ?? 0);
                      const isStockReady = availableStock >= (rec.quantity || 1);
                      const cleanItemDesc = String(rec.description || '')
                        .replace(/\[Livraison Différée\s*-?\s*Attente Fournisseur\]/gi, '')
                        .replace(/\[Livraison Différée\]/gi, '')
                        .trim();

                      return (
                        <tr key={rec.id} className="hover:bg-amber-50/30 transition-colors">
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900">{studentName}</div>
                            <div className="text-[10px] font-semibold text-slate-500">{className}</div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-800">{cleanItemDesc || rec.description}</span>
                              <span className="text-[9px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded whitespace-nowrap">
                                Différé
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {rec.transaction_id || rec.id.slice(0, 8)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-slate-900 font-mono tabular-nums whitespace-nowrap">
                            {rec.quantity || 1}
                          </td>
                          <td className="px-3 py-2.5 text-center text-slate-600 whitespace-nowrap tabular-nums">
                            {rec.created_at ? new Date(rec.created_at).toLocaleDateString('fr-FR') : 'N/A'}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {isStockReady ? (
                              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-md text-[10px] font-bold inline-flex items-center gap-1 border border-emerald-200">
                                <CheckCircle2 size={11} /> Prêt ({availableStock})
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md text-[10px] font-bold inline-flex items-center gap-1 border border-amber-200">
                                <Clock size={11} /> En attente ({availableStock})
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleMarkDelivered(rec)}
                              className={`px-3 py-1.5 rounded-lg font-bold text-[11px] shadow-2xs transition-all inline-flex items-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap ${
                                isStockReady
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-slate-900 hover:bg-slate-800 text-white'
                              }`}
                            >
                              <CheckCircle size={13} />
                              <span>Livrer</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      {/* MODAL MODIFICATION RAPIDE DE PRIX CATALOGUE (POUR DIRECTION/ÉCONOME) */}
      {editingPriceItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-500/20 rounded-xl flex items-center justify-center border border-indigo-400/30 text-indigo-300">
                  <Edit2 size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-white">Mise à jour Prix Catalogue</h3>
                  <p className="text-xs text-slate-300 font-medium">{editingPriceItem.label}</p>
                </div>
              </div>
              <button
                onClick={() => setEditingPriceItem(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveQuickPrice} className="p-6 space-y-4">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Prix Actuel :</span>
                <span className="font-mono font-black text-slate-900 text-sm">{editingPriceItem.current_price.toLocaleString()} HTG</span>
              </div>

              <div>
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
                  Nouveau Prix Vente Élève (HTG Gourdes)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    autoFocus
                    value={editingPriceItem.new_price}
                    onChange={(e) => setEditingPriceItem({ ...editingPriceItem, new_price: e.target.value })}
                    className="w-full pl-3.5 pr-14 py-2.5 bg-white border border-slate-300 rounded-xl text-lg font-black font-mono text-slate-900 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/10"
                    placeholder="Ex: 250"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono font-bold text-xs text-slate-400">
                    HTG
                  </span>
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditingPriceItem(null)}
                  className="flex-1 py-3 border border-slate-200 text-slate-600 font-bold text-xs rounded-xl hover:bg-slate-50 transition-all"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-indigo-600 text-white font-bold text-xs rounded-xl hover:bg-indigo-500 shadow-md transition-all flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
                  Enregistrer Prix
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    );
  };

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
                <Package size={12} className="text-indigo-400 shrink-0" />
                <span>Économat</span>
                <span className="text-slate-600">•</span>
                <span className="inline-flex items-center gap-1 bg-indigo-500/20 text-indigo-100 text-[9.5px] px-2 py-0.5 rounded-full border border-indigo-400/30 font-extrabold normal-case tracking-normal">
                  <Building2 size={10} className="shrink-0" />
                  <span className="truncate max-w-[140px]">
                    {!isSingleCampus && activeCampusName ? activeCampusName : (isSiegeActive ? 'Siège / Tous' : 'Annexe')}
                  </span>
                </span>
                {selectedYearObj && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-emerald-300 font-extrabold">{selectedYearObj.label}</span>
                  </>
                )}
                {!canEditPrices && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-amber-300 bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 rounded-full normal-case tracking-normal">
                    <Lock size={9} /> Tarifs verrouillés
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight truncate">
                Fournitures &amp; Services
              </h2>
            </div>
          </div>

          {/* KPI DYNAMIQUE INTÉGRÉ */}
          <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 self-start sm:self-auto shrink-0">
            <div className={`p-2 rounded-lg border ${
              viewMode === 'inventory'
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
                : viewMode === 'catalog'
                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
            }`}>
              {viewMode === 'inventory' ? <Package size={17} /> : viewMode === 'catalog' ? <Tag size={17} /> : <ShoppingBag size={17} />}
            </div>
            <div className="text-right">
              {viewMode === 'sales' && (
                <>
                  <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                    Encaissé ({displayedStats.countTransactions})
                  </p>
                  <p className="text-lg sm:text-xl font-black text-emerald-400 font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                    {displayedStats.totalEncaisse.toLocaleString()}{' '}
                    <span className="text-[11px] text-emerald-300 font-bold font-sans">HTG</span>
                  </p>
                  {(displayedStats.totalVendu - displayedStats.totalEncaisse) > 0 && (
                    <p className="text-[9.5px] font-semibold text-amber-300 tabular-nums mt-0.5">
                      Reste dû : {(displayedStats.totalVendu - displayedStats.totalEncaisse).toLocaleString()} HTG
                    </p>
                  )}
                </>
              )}
              {viewMode === 'catalog' && (
                <>
                  <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                    Articles Actifs
                  </p>
                  <p className="text-lg sm:text-xl font-black text-white font-mono tabular-nums leading-tight mt-0.5">
                    {catalog.length}
                  </p>
                  <p className="text-[9.5px] font-semibold text-indigo-200 tabular-nums mt-0.5">
                    {inventoryStats.physicalItems.length} physiques · {inventoryStats.serviceItems.length} serv.
                  </p>
                </>
              )}
              {viewMode === 'inventory' && (
                <>
                  <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                    Valeur Stock
                  </p>
                  <p className="text-lg sm:text-xl font-black text-emerald-400 font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                    {inventoryStats.totalValue.toLocaleString()}{' '}
                    <span className="text-[11px] text-emerald-300 font-bold font-sans">HTG</span>
                  </p>
                  <p className="text-[9.5px] font-semibold text-amber-300 tabular-nums mt-0.5">
                    {inventoryStats.alertCount > 0 ? `${inventoryStats.alertCount} alerte(s) stock` : 'Stock sain'}
                  </p>
                </>
              )}
              {viewMode === 'pos' && (
                <>
                  <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                    Point de Vente
                  </p>
                  <p className="text-sm font-black text-white leading-tight mt-0.5">Caisse active</p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* BARRE ONGLETS + ACTIONS CONTEXTUELLES INTÉGRÉE */}
        <div className="px-3.5 sm:px-4 py-2 border-t border-white/10 bg-slate-950/30 flex flex-col lg:flex-row lg:items-center justify-between gap-2 rounded-b-2xl">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button 
              type="button"
              onClick={() => setViewMode("sales")} 
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === "sales" 
                  ? "bg-white text-slate-900 shadow-xs" 
                  : "text-slate-300 hover:text-white hover:bg-white/10"
              }`}
            >
              <ShoppingBag size={13.5} className="shrink-0" />
              <span>Transactions</span>
              <span className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                viewMode === "sales" ? "bg-indigo-100 text-indigo-800" : "bg-white/15 text-slate-200"
              }`}>
                {groupedRecords.length}
              </span>
            </button>
            
            <button 
              type="button"
              onClick={() => setViewMode("catalog")} 
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === "catalog" 
                  ? "bg-white text-slate-900 shadow-xs" 
                  : "text-slate-300 hover:text-white hover:bg-white/10"
              }`}
            >
              <Tag size={13.5} className="shrink-0" />
              <span>Catalogue</span>
              <span className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                viewMode === "catalog" ? "bg-indigo-100 text-indigo-800" : "bg-white/15 text-slate-200"
              }`}>
                {catalog.length}
              </span>
            </button>
            
            <button 
              type="button"
              onClick={() => setViewMode("inventory")} 
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === "inventory" 
                  ? "bg-white text-slate-900 shadow-xs" 
                  : "text-slate-300 hover:text-white hover:bg-white/10"
              }`}
            >
              <Package size={13.5} className="shrink-0" />
              <span>Stocks</span>
              {inventoryStats.alertCount > 0 && (
                <span className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                  viewMode === "inventory" ? "bg-amber-400 text-slate-950" : "bg-amber-500/30 text-amber-200"
                }`}>
                  {inventoryStats.alertCount}
                </span>
              )}
            </button>
          </div>

          {/* ACTIONS CONTEXTUELLES */}
          <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
            {viewMode === 'sales' && (
              <button 
                type="button"
                onClick={() => setViewMode('pos')} 
                className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg font-extrabold text-xs transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
              >
                <Plus size={14} /> Nouvelle Vente
              </button>
            )}

            {viewMode === 'catalog' && canEditPrices && (
              <>
                {catalog.length === 0 && academicYears.length > 1 && (
                  <button 
                    type="button"
                    onClick={() => setShowMigrateModal(true)}
                    disabled={isMigrating} 
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg font-bold text-xs transition-colors flex items-center gap-1.5 border border-white/15 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={13} className={isMigrating ? 'animate-spin' : ''} />
                    Migrer
                  </button>
                )}
                <button 
                  type="button"
                  onClick={() => { setCatalogFormData({id:'', label:'', unit_price:'', category:'Fourniture', currency: 'HTG', planned_exchange_rate: '132.50', stock_quantity: '', low_stock_threshold: '5', discipline_name: '', unit_measure: 'Pièce'}); setShowCatalogModal(true); }} 
                  className="px-3.5 py-1.5 bg-indigo-500 hover:bg-indigo-400 text-white rounded-lg font-bold text-xs transition-colors active:scale-95 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <Plus size={14} /> Nouvel Article
                </button>
              </>
            )}

            {viewMode === 'inventory' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowUnitHarmonizerModal(true)}
                  className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-slate-100 font-semibold text-xs rounded-lg border border-white/15 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                  title="Harmoniser les unités de mesure"
                >
                  <Layers size={13} className="text-amber-300" />
                  <span>Unités</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowInventorySheetModal(true)}
                  className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-slate-100 font-semibold text-xs rounded-lg border border-white/15 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                  title="Imprimer la fiche A4 d'inventaire"
                >
                  <Printer size={13} className="text-indigo-300" />
                  <span>Fiche A4</span>
                </button>

                <div className="relative inline-flex items-stretch rounded-lg shadow-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseMode('batch');
                      if (batchItems.length === 0 || (batchItems.length === 1 && !batchItems[0].item_id)) {
                        setBatchItems([{ item_id: '', quantity: '10', unit_cost: '' }]);
                      }
                      if (!batchSupplier && knownSuppliers.length > 0) setBatchSupplier(knownSuppliers[0]);
                      setShowPurchaseModal(true);
                      setShowSupplyMenu(false);
                    }}
                    className="px-3 py-1.5 bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs rounded-l-lg transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer border-r border-indigo-400/50 whitespace-nowrap"
                  >
                    <Plus size={13} />
                    <span>Bon de Commande</span>
                    {inventoryStats.alertCount > 0 && (
                      <span className="bg-amber-400 text-slate-950 font-black text-[9.5px] px-1.5 py-0.2 rounded-full tabular-nums">
                        {inventoryStats.alertCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSupplyMenu(!showSupplyMenu)}
                    className="px-2 py-1.5 bg-indigo-500 hover:bg-indigo-400 text-white rounded-r-lg transition-all flex items-center justify-center cursor-pointer"
                    aria-expanded={showSupplyMenu}
                    title="Options d'approvisionnement"
                  >
                    <ChevronDown size={13} className={`transition-transform duration-200 ${showSupplyMenu ? 'rotate-180' : ''}`} />
                  </button>

                  {showSupplyMenu && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowSupplyMenu(false)} />
                      <div className="absolute right-0 top-full mt-2 w-60 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 p-1.5 animate-in fade-in zoom-in-95 duration-150">
                        <button
                          type="button"
                          onClick={() => {
                            setPurchaseMode('batch');
                            if (batchItems.length === 0 || (batchItems.length === 1 && !batchItems[0].item_id)) {
                              setBatchItems([{ item_id: '', quantity: '10', unit_cost: '' }]);
                            }
                            if (!batchSupplier && knownSuppliers.length > 0) setBatchSupplier(knownSuppliers[0]);
                            setShowPurchaseModal(true);
                            setShowSupplyMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-2 cursor-pointer"
                        >
                          <FileText size={14} className="text-indigo-400 shrink-0" />
                          <span>Bon de Commande Groupé</span>
                        </button>

                        {inventoryStats.alertCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowSupplyMenu(false);
                              handleFillLowStockBatch();
                            }}
                            className="w-full text-left px-2.5 py-2 text-xs font-semibold text-amber-300 hover:text-amber-200 hover:bg-amber-950/40 rounded-lg transition-colors flex items-center gap-2 cursor-pointer mt-0.5 border border-amber-500/20"
                          >
                            <Zap size={14} className="text-amber-400 shrink-0" />
                            <span className="flex-1">Pré-remplir Alertes</span>
                            <span className="bg-amber-400 text-slate-950 text-[9.5px] font-black px-1.5 py-0.2 rounded-full tabular-nums">
                              {inventoryStats.alertCount}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setPurchaseMode('single');
                            setPurchaseFormData({
                              item_id: '',
                              quantity: '10',
                              unit_cost: '',
                              supplier: knownSuppliers[0] || '',
                              date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
                            });
                            setShowPurchaseModal(true);
                            setShowSupplyMenu(false);
                          }}
                          className="w-full text-left px-2.5 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-2 cursor-pointer mt-0.5"
                        >
                          <Plus size={14} className="text-slate-400 shrink-0" />
                          <span>Achat Direct Rapide</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {!isSiegeActive && (
        <div className="bg-amber-50/80 border border-amber-200/80 text-amber-900 px-3 py-1.5 rounded-xl text-[11px] flex items-center gap-2 print:hidden">
          <AlertCircle className="shrink-0 text-amber-600" size={13} />
          <span className="truncate"><strong className="font-bold">Annexe :</strong> modifications locales journalisées.</span>
        </div>
      )}

      {viewMode === 'sales' && (
        <>
          {/* STATS GLOBALES COMPACTES */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
            <div className="bg-white rounded-xl p-3 sm:p-3.5 shadow-2xs border border-slate-200/80 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1 truncate">Transactions</p>
                <p className="text-lg sm:text-xl font-black text-slate-900 tabular-nums leading-tight">{displayedStats.countTransactions}</p>
                <p className="text-[10px] text-slate-400 font-medium mt-0.5 truncate">
                  {dateFilterFrom || dateFilterTo ? 'Période filtrée' : 'Session active'}
                </p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                <Receipt size={17} />
              </div>
            </div>

            <div className="bg-white rounded-xl p-3 sm:p-3.5 shadow-2xs border border-slate-200/80 border-l-[3px] border-l-indigo-500 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1 truncate">Total Vendu</p>
                <p className="text-lg sm:text-xl font-black text-slate-900 tabular-nums leading-tight truncate">
                  {displayedStats.totalVendu.toLocaleString()} <span className="text-[10px] font-semibold text-slate-400">HTG</span>
                </p>
                <p className="text-[10px] text-slate-400 font-medium mt-0.5 truncate">Brut engagé</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <ShoppingBag size={17} />
              </div>
            </div>

            <div className="bg-white rounded-xl p-3 sm:p-3.5 shadow-2xs border border-slate-200/80 border-l-[3px] border-l-emerald-500 flex justify-between items-center gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1 truncate">Encaissé</p>
                <p className="text-lg sm:text-xl font-black text-emerald-600 tabular-nums leading-tight truncate">
                  {displayedStats.totalEncaisse.toLocaleString()} <span className="text-[10px] font-semibold text-emerald-600/70">HTG</span>
                </p>
                <p className="text-[10px] text-emerald-600/80 font-medium mt-0.5 truncate">Perçu en caisse</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 size={17} />
              </div>
            </div>

            <div className="bg-white rounded-xl p-3 sm:p-3.5 shadow-2xs border border-slate-200/80 border-l-[3px] border-l-amber-500 flex justify-between items-center gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase text-slate-400 tracking-wider leading-none mb-1 truncate">Reste dû</p>
                <p className="text-lg sm:text-xl font-black text-amber-600 tabular-nums leading-tight truncate">
                  {(displayedStats.totalVendu - displayedStats.totalEncaisse).toLocaleString()} <span className="text-[10px] font-semibold text-amber-600/70">HTG</span>
                </p>
                <p className="text-[10px] text-amber-600/80 font-medium mt-0.5 truncate">Créances</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <DollarSign size={17} />
              </div>
            </div>
          </div>

          {/* BARRE DE FILTRAGE TRANSACTIONS COMPACTE */}
          <div className="bg-white p-2.5 sm:p-3 rounded-2xl shadow-2xs border border-slate-200/80 space-y-2 print:hidden">
            <div className="flex flex-col lg:flex-row gap-2 items-stretch lg:items-center justify-between">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                <input 
                  type="text" 
                  placeholder={`Rechercher ${terminology.student.toLowerCase()}, réf. ou article...`} 
                  className="w-full h-9 pl-8.5 pr-8 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/15 focus:border-indigo-500 transition-all text-slate-900 text-xs font-medium placeholder:text-slate-400"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
                {searchTerm && (
                  <button type="button" onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl shrink-0">
                <button 
                  type="button"
                  onClick={() => setStatusFilter('all')} 
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'}`}
                >
                  Toutes
                </button>
                <button 
                  type="button"
                  onClick={() => setStatusFilter('paid')} 
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${statusFilter === 'paid' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-500 hover:text-emerald-700'}`}
                >
                  Soldées
                </button>
                <button 
                  type="button"
                  onClick={() => setStatusFilter('unpaid')} 
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${statusFilter === 'unpaid' ? 'bg-amber-600 text-white shadow-2xs' : 'text-slate-500 hover:text-amber-700'}`}
                >
                  Créances
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-2 pt-2 border-t border-slate-100 items-center">
              <div className="md:col-span-4">
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYearId}
                  onSelectYear={(yearId) => setSelectedYearId(yearId)}
                  size="sm"
                  colorScheme="slate"
                />
              </div>

              <div className="md:col-span-3">
                <DatePickerPill
                  selectedDate={dateFilterFrom}
                  onSelectDate={(d) => setDateFilterFrom(d)}
                  labelPrefix="Du"
                  placeholder="Date début"
                  clearable
                  variant="field"
                  size="sm"
                  colorScheme="slate"
                  className="w-full"
                />
              </div>

              <div className="md:col-span-3">
                <DatePickerPill
                  selectedDate={dateFilterTo}
                  onSelectDate={(d) => setDateFilterTo(d)}
                  labelPrefix="Au"
                  placeholder="Date fin"
                  clearable
                  variant="field"
                  size="sm"
                  colorScheme="slate"
                  className="w-full"
                />
              </div>

              <div className="md:col-span-2 flex justify-center">
                <button type="button" onClick={fetchData} title="Actualiser" className="h-9 px-3 w-full justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all border border-slate-200 flex items-center gap-1.5 cursor-pointer">
                  <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                  <span>Actualiser</span>
                </button>
              </div>
            </div>
          </div>

          {/* TABLEAU DES TRANSACTIONS */}
          <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden min-h-[340px] print:hidden">
             {loading ? (
                <div className="py-8">
                  <FluidLoadingState 
                    message="Chargement des transactions..." 
                    subtext="Récupération des ventes et encaissements..." 
                  />
                  <SkeletonTable rows={5} />
                </div>
             ) : (
             <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                   <thead>
                      <tr className="bg-slate-900 text-[10px] font-bold tracking-wider text-slate-200 uppercase">
                         <th className="px-4 py-2.5 whitespace-nowrap">{terminology.student} &amp; {terminology.class}</th>
                         <th className="px-4 py-2.5">Désignation / Panier</th>
                         <th className="px-4 py-2.5 text-right whitespace-nowrap">Total</th>
                         <th className="px-4 py-2.5 text-right whitespace-nowrap">Perçu</th>
                         <th className="px-4 py-2.5 text-center whitespace-nowrap">Statut</th>
                         <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                   </thead>
                   <tbody className="divide-y divide-slate-100">
                      {filteredGroupedRecords.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-6 py-16 text-center text-slate-400 font-bold text-xs">
                            Aucune transaction enregistrée pour cette sélection.
                          </td>
                        </tr>
                      ) : (
                        paginatedGroupedRecords.map((group) => {
                        const balance = group.total_amount - group.paid_amount;
                        const isExpanded = expandedGroups[group.group_key];
                        const studentName = formatStudentName(group.student?.last_name, group.student?.first_name).fullName;
                        const initials = studentName.split(' ').map((n: string) => n[0]).join('').substring(0,2).toUpperCase();

                        return (
                          <React.Fragment key={group.group_key}>
                            <tr className="group hover:bg-indigo-50/25 transition-all cursor-pointer" onClick={() => toggleGroup(group.group_key)}>
                              <td className="px-4 py-3">
                                 <div className="flex items-center gap-2.5">
                                   <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-black text-[11px] flex items-center justify-center shrink-0 border border-slate-200">
                                     {initials || 'ST'}
                                   </div>
                                   <div className="min-w-0">
                                     <p className="font-bold text-slate-900 text-xs whitespace-nowrap">{studentName}</p>
                                     <div className="flex items-center gap-1.5 mt-0.5">
                                       <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded whitespace-nowrap">{group.student?.class?.name || 'N/A'}</span>
                                       <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
                                         {new Date(group.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}
                                       </span>
                                     </div>
                                   </div>
                                 </div>
                              </td>

                              <td className="px-4 py-3">
                                 <div className="flex items-center gap-1.5">
                                   <Tag size={13} className="text-slate-400 shrink-0" />
                                   <span className="text-xs font-semibold text-slate-800 truncate max-w-[240px]">
                                     {group.items.length > 1 ? `${group.items.length} articles (Panier)` : group.items[0].description}
                                   </span>
                                   {group.items.length > 1 && (
                                     <ChevronDown size={13} className={`text-slate-400 transition-transform shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                                   )}
                                 </div>
                                 {group.transaction_id !== 'Vente Individuelle' && (
                                   <p className="text-[10px] font-mono font-bold text-slate-400 mt-0.5">{group.transaction_id}</p>
                                 )}
                              </td>

                              <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 text-xs whitespace-nowrap tabular-nums">{group.total_amount.toLocaleString()} G</td>
                              <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600 text-xs whitespace-nowrap tabular-nums">{group.paid_amount.toLocaleString()} G</td>
                              
                              <td className="px-4 py-3 text-center whitespace-nowrap">
                                 <span className={`px-2 py-0.5 rounded-md font-black text-[10px] uppercase border tracking-wider inline-block ${balance <= 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                    {balance <= 0 ? 'SOLDÉ' : `${balance.toLocaleString()} G`}
                                 </span>
                              </td>

                              <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                 <div className="inline-flex items-center justify-end gap-0.5">
                                    <button type="button" onClick={() => setPrintJob(group)} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all cursor-pointer" title="Imprimer reçu"><Printer size={15} /></button>
                                    <button type="button" onClick={() => setShowHistoryModal(group.items[0])} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-all cursor-pointer" title="Historique"><History size={15} /></button>
                                    <button type="button" onClick={() => { setDeleteId(group.transaction_id !== 'Vente Individuelle' ? group.transaction_id : group.items[0].id); setDeleteType('record'); }} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer" title="Supprimer"><Trash2 size={15} /></button>
                                 </div>
                              </td>
                            </tr>
                            {isExpanded && group.items.length > 1 && group.items.map((item: any) => (
                              <tr key={item.id} className="bg-slate-50/50 border-l-4 border-slate-400">
                                <td className="px-6 py-2.5 pl-12 text-[11px] font-bold text-slate-400 uppercase">
                                  Détail Panier
                                </td>
                                <td className="px-6 py-2.5 text-xs font-semibold text-slate-700">
                                  {item.description}
                                </td>
                                <td className="px-6 py-2.5 text-right font-mono text-xs text-slate-600">{item.total_amount.toLocaleString()} G</td>
                                <td className="px-6 py-2.5 text-right font-mono text-xs text-emerald-600 font-bold">{(item.paid_amount || 0).toLocaleString()} G</td>
                                <td className="px-6 py-2.5 text-center"></td>
                                <td className="px-6 py-2.5 text-center">
                                  <button onClick={() => { setDeleteId(item.id); setDeleteType('record'); }} className="p-1 text-slate-400 hover:text-rose-600 rounded-lg transition-all" title="Supprimer cet article"><Trash2 size={13} /></button>
                                </td>
                              </tr>
                            ))}
                          </React.Fragment>
                        );
                      })
                    )}
                   </tbody>
                </table>
             </div>
             )}

             {/* PAGINATION DES TRANSACTIONS */}
             {!loading && filteredGroupedRecords.length > 0 && (
               <TablePagination
                 currentPage={safeSalesPage}
                 totalItems={filteredGroupedRecords.length}
                 itemsPerPage={salesPerPage}
                 onPageChange={(page) => setSalesPage(page)}
                 onItemsPerPageChange={(size) => setSalesPerPage(size)}
                 itemsPerPageOptions={[10, 25, 50, 100]}
                 itemLabel="transactions"
               />
             )}
          </div>
        </>
      )}

      {viewMode === 'catalog' && (
        /* VUE GESTION CATALOGUE OFFICIEL — DENSE, MODERNE & RESPONSIVE */
        <div className="space-y-3 animate-in fade-in duration-200">
           {/* BARRE DE FILTRAGE CATALOGUE COMPACTE */}
           <div className="bg-white p-2.5 sm:p-3 rounded-2xl shadow-2xs border border-slate-200/80 space-y-2">
             <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
               <div className="relative flex-1 min-w-0">
                 <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                 <input 
                   type="text" 
                   placeholder="Rechercher un article du catalogue..." 
                   className="w-full h-9 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all text-slate-900 text-xs sm:text-[13px] font-medium placeholder:text-slate-400"
                   value={catalogSearchTerm}
                   onChange={e => setCatalogSearchTerm(e.target.value)}
                 />
                 {catalogSearchTerm && (
                   <button type="button" onClick={() => setCatalogSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label="Effacer">
                     <X size={14} />
                   </button>
                 )}
               </div>

               <div className="flex items-center gap-2 shrink-0 justify-between sm:justify-end">
                 <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 h-9">
                   <button 
                     type="button"
                     onClick={() => setCatalogViewMode('table')}
                     className={`h-8 w-8 inline-flex items-center justify-center rounded-lg transition-all cursor-pointer ${catalogViewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'}`}
                     title="Vue Tableau"
                     aria-label="Vue Tableau"
                   >
                     <ListFilter size={15} />
                   </button>
                   <button 
                     type="button"
                     onClick={() => setCatalogViewMode('grid')}
                     className={`h-8 w-8 inline-flex items-center justify-center rounded-lg transition-all cursor-pointer ${catalogViewMode === 'grid' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'}`}
                     title="Vue Grille"
                     aria-label="Vue Grille"
                   >
                     <LayoutGrid size={15} />
                   </button>
                 </div>
               </div>
             </div>

             <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-100">
               <SelectPill
                 options={[
                   { value: 'Tous', label: `Toutes catégories (${CATEGORIES.length})` },
                   ...CATEGORIES.map(cat => ({ value: cat, label: cat }))
                 ]}
                 value={activeCatalogCat}
                 onChange={(val) => setActiveCatalogCat(val)}
                 icon={Filter}
                 variant="field"
                 size="sm"
                 colorScheme="slate"
                 className="w-full"
                 searchable={CATEGORIES.length > 6}
                 searchPlaceholder="Rechercher une catégorie..."
               />

               <SelectPill
                 options={[
                   { value: 'Tous', label: `Toutes les ${terminology.classes.toLowerCase()}` },
                   ...disciplinesList.map(disc => ({ value: disc, label: disc }))
                 ]}
                 value={selectedDisciplineFilter}
                 onChange={(val) => setSelectedDisciplineFilter(val)}
                 icon={ListFilter}
                 variant="field"
                 size="sm"
                 colorScheme="slate"
                 className="w-full"
                 searchable={disciplinesList.length > 6}
                 searchPlaceholder={`Filtrer (${terminology.class.toLowerCase()})...`}
               />

               <div className="sm:col-span-2 lg:col-span-1">
                 <AcademicSessionPill
                   academicYears={academicYears}
                   selectedYearId={selectedYearId}
                   onSelectYear={(yearId) => setSelectedYearId(yearId)}
                   size="sm"
                   colorScheme="slate"
                 />
               </div>
             </div>
           </div>

           {selectedDisciplineFilter !== 'Tous' && filteredCatalog.filter(item => item.discipline_name === selectedDisciplineFilter).length === 0 && (
             <div className="bg-indigo-50/80 border border-indigo-100 rounded-xl px-3.5 py-2.5 text-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
               <div className="flex gap-2.5 items-start sm:items-center min-w-0">
                 <div className="w-8 h-8 bg-indigo-100 text-indigo-600 rounded-lg flex items-center justify-center shrink-0"><Sparkles size={15} /></div>
                 <div className="min-w-0">
                   <h4 className="font-extrabold text-xs text-slate-900 truncate">Kit recommandé : {selectedDisciplineFilter}</h4>
                   <p className="text-[11px] text-slate-500 leading-snug">Aucun article configuré — générez un pack standard en un clic.</p>
                 </div>
               </div>
               {canEditPrices && (
                 <button 
                   type="button"
                   onClick={handleGenerateRecs}
                   disabled={isGeneratingRecs}
                   className="h-8 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] rounded-lg transition-colors flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                 >
                   {isGeneratingRecs ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                   Générer le Kit
                 </button>
               )}
             </div>
           )}

           {catalogViewMode === 'grid' ? (
             /* VUE GRILLE COMPACTE & RESPONSIVE */
             <div className="space-y-3">
               <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
                 {paginatedCatalog.map(item => {
                   const isService = item.category === 'Service';
                   const isLowStock = !isService && (item.stock_quantity || 0) <= (item.low_stock_threshold || 5);
                   const itemCurr = item.currency || 'HTG';
                   const unit = getItemUnitMeasure(item);
                   return (
                     <div key={item.id} className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-2xs hover:shadow-sm hover:border-indigo-200/70 transition-all flex flex-col justify-between group">
                       <div className="space-y-2">
                         <div className="flex items-center justify-between gap-1.5">
                           <span className="px-2 py-0.5 bg-slate-100 text-slate-600 font-bold text-[9.5px] uppercase tracking-wider rounded-md border border-slate-200/70 truncate">
                             {item.category}
                           </span>
                           {isService ? (
                             <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 whitespace-nowrap bg-indigo-50 text-indigo-600 border border-indigo-200/70">
                               Service
                             </span>
                           ) : (
                             <span className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums font-bold shrink-0 whitespace-nowrap ${
                               isLowStock
                                 ? 'bg-rose-50 text-rose-600 border border-rose-200/70'
                                 : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                             }`}>
                               {formatQuantityWithUnit(item.stock_quantity || 0, unit)}
                             </span>
                           )}
                         </div>
                         
                         <h3 className="font-bold text-slate-900 text-[13px] leading-snug group-hover:text-indigo-600 transition-colors line-clamp-2" title={item.label}>
                           {item.label}
                         </h3>
                         
                         <div className="flex items-center gap-1.5 min-h-[20px]">
                           {item.discipline_name ? (
                             <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded-md truncate">
                               <Tag size={10} className="shrink-0" /> {item.discipline_name}
                             </span>
                           ) : (
                             <span className="text-[10px] font-medium text-slate-400">
                               Toutes les {terminology.classes.toLowerCase()}
                             </span>
                           )}
                         </div>
                       </div>

                       <div className="pt-2.5 mt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                         <div className="min-w-0 tabular-nums whitespace-nowrap">
                           <p className="text-sm font-black text-slate-900 leading-none">
                             {itemCurr === 'USD' ? `$${Number(item.unit_price || 0).toLocaleString()}` : Number(item.unit_price || 0).toLocaleString()}
                             <span className="text-[10px] font-semibold text-slate-400 ml-1">{itemCurr}</span>
                             <span className="text-[10px] font-normal text-slate-400"> / {unit}</span>
                           </p>
                         </div>

                         {canEditPrices && (
                           <div className="flex items-center gap-0.5 shrink-0">
                             <button 
                               type="button"
                               onClick={() => { setCatalogFormData({id: item.id, label: item.label, unit_price: item.unit_price.toString(), category: item.category, currency: item.currency || 'HTG', planned_exchange_rate: (item.planned_exchange_rate || 132.50).toString(), stock_quantity: (item.stock_quantity || 0).toString(), low_stock_threshold: (item.low_stock_threshold || 5).toString(), discipline_name: getItemCleanDiscipline(item) || '', unit_measure: unit}); setShowCatalogModal(true); }} 
                               className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer" 
                               title="Modifier / Ajuster le prix"
                             >
                               <Edit2 size={14} />
                             </button>
                             <button 
                               type="button"
                               onClick={() => { setDeleteId(item.id); setDeleteType('catalog'); }} 
                               className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer" 
                               title="Supprimer"
                             >
                               <Trash2 size={14} />
                             </button>
                           </div>
                         )}
                       </div>
                     </div>
                   );
                 })}
                 {filteredCatalog.length === 0 && (
                   <div className="col-span-full py-12 bg-white rounded-2xl border border-slate-200/80 text-center">
                     <AlertCircle size={32} className="mx-auto text-slate-300 mb-2" />
                     <p className="text-slate-500 font-bold text-xs">Aucun article dans cette sélection</p>
                   </div>
                 )}
               </div>

               {filteredCatalog.length > 0 && (
                 <div className="bg-white rounded-xl shadow-2xs border border-slate-200/80 overflow-hidden">
                   <TablePagination
                     currentPage={safeCatalogPage}
                     totalItems={filteredCatalog.length}
                     itemsPerPage={catalogPerPage}
                     onPageChange={(page) => setCatalogPage(page)}
                     onItemsPerPageChange={(size) => setCatalogPerPage(size)}
                     itemsPerPageOptions={[12, 24, 48, 96]}
                     itemLabel="articles"
                   />
                 </div>
               )}
             </div>
           ) : (
             /* VUE LISTE MOBILE & TABLEAU COMPACT DESKTOP/TABLETTE */
             <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
               {/* LISTE COMPACTE MOBILE (< md) */}
               <div className="md:hidden divide-y divide-slate-100">
                 {paginatedCatalog.map(item => {
                   const isService = item.category === 'Service';
                   const isLowStock = !isService && (item.stock_quantity || 0) <= (item.low_stock_threshold || 5);
                   const itemCurr = item.currency || 'HTG';
                   const unit = getItemUnitMeasure(item);
                   return (
                     <div key={item.id} className="px-3.5 py-2.5 flex items-start justify-between gap-2.5 hover:bg-slate-50/70 transition-colors">
                       <div className="min-w-0 flex-1 space-y-1">
                         <div className="flex items-center gap-1.5 flex-wrap">
                           <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[9px] font-bold uppercase tracking-wider border border-slate-200/60">
                             {item.category}
                           </span>
                           {isService ? (
                             <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-600 border border-indigo-100">
                               Service
                             </span>
                           ) : (
                             <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold tabular-nums ${
                               isLowStock ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                             }`}>
                               {formatQuantityWithUnit(item.stock_quantity || 0, unit)}
                             </span>
                           )}
                         </div>
                         <p className="text-[13px] font-bold text-slate-900 leading-snug">{item.label}</p>
                         <div className="flex items-center gap-2 text-[10.5px] text-slate-400">
                           <span className="truncate">
                             {item.discipline_name || `Toutes les ${terminology.classes.toLowerCase()}`}
                           </span>
                         </div>
                       </div>

                       <div className="flex flex-col items-end gap-1.5 shrink-0">
                         <span className="text-[13px] font-black text-slate-900 tabular-nums whitespace-nowrap">
                           {itemCurr === 'USD' ? `$${Number(item.unit_price || 0).toLocaleString()}` : Number(item.unit_price || 0).toLocaleString()}
                           <span className="text-[9.5px] font-semibold text-slate-400 ml-0.5">{itemCurr}/{unit}</span>
                         </span>
                         {canEditPrices && (
                           <div className="flex items-center gap-1">
                             <button
                               type="button"
                               onClick={() => {
                                 setQuickUnitItem(item);
                                 setQuickUnitValue(unit);
                               }}
                               className="h-7 px-1.5 bg-indigo-50 text-indigo-700 rounded-lg border border-indigo-200/70 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                               title="Modifier l'unité"
                             >
                               {unit}
                             </button>
                             <button
                               type="button"
                               onClick={() => { setCatalogFormData({id: item.id, label: item.label, unit_price: item.unit_price.toString(), category: item.category, currency: item.currency || 'HTG', planned_exchange_rate: (item.planned_exchange_rate || 132.50).toString(), stock_quantity: (item.stock_quantity || 0).toString(), low_stock_threshold: (item.low_stock_threshold || 5).toString(), discipline_name: getItemCleanDiscipline(item) || '', unit_measure: unit}); setShowCatalogModal(true); }}
                               className="w-7 h-7 inline-flex items-center justify-center text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg border border-slate-200/70 cursor-pointer"
                               title="Modifier"
                             >
                               <Edit2 size={13} />
                             </button>
                             <button
                               type="button"
                               onClick={() => { setDeleteId(item.id); setDeleteType('catalog'); }}
                               className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200/70 cursor-pointer"
                               title="Supprimer"
                             >
                               <Trash2 size={13} />
                             </button>
                           </div>
                         )}
                       </div>
                     </div>
                   );
                 })}
                 {filteredCatalog.length === 0 && (
                   <div className="py-12 px-4 text-center">
                     <AlertCircle size={32} className="mx-auto text-slate-300 mb-2" />
                     <p className="text-slate-500 font-bold text-xs">Aucun article dans cette sélection</p>
                   </div>
                 )}
               </div>

               {/* TABLEAU DENSE DESKTOP / TABLETTE (md+) */}
               <div className="hidden md:block overflow-x-auto">
                 <table className="w-full text-left border-collapse">
                   <thead>
                     <tr className="bg-slate-900 text-[10px] font-bold tracking-wider text-slate-200 uppercase">
                       <th className="px-3.5 lg:px-4 py-2.5 whitespace-nowrap">Catégorie</th>
                       <th className="px-3.5 lg:px-4 py-2.5">Article &amp; {terminology.class}</th>
                       <th className="px-3 lg:px-4 py-2.5 whitespace-nowrap">Unité</th>
                       <th className="px-3 lg:px-4 py-2.5 text-right whitespace-nowrap">Stock</th>
                       <th className="px-3 lg:px-4 py-2.5 text-right whitespace-nowrap">Prix Unitaire</th>
                       {canEditPrices && <th className="px-3 lg:px-4 py-2.5 text-right whitespace-nowrap w-[84px]">Actions</th>}
                     </tr>
                   </thead>
                   <tbody className="divide-y divide-slate-100">
                     {paginatedCatalog.map(item => {
                       const isService = item.category === 'Service';
                       const isLowStock = !isService && (item.stock_quantity || 0) <= (item.low_stock_threshold || 5);
                       const itemCurr = item.currency || 'HTG';
                       const unit = getItemUnitMeasure(item);
                       return (
                         <tr key={item.id} className="group hover:bg-indigo-50/30 transition-colors">
                           <td className="px-3.5 lg:px-4 py-2 whitespace-nowrap">
                             <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-bold text-[9.5px] tracking-wider uppercase border border-slate-200/70">
                               {item.category}
                             </span>
                           </td>
                           <td className="px-3.5 lg:px-4 py-2 min-w-[200px]">
                             <p className="text-[13px] font-bold text-slate-900 leading-snug">{item.label}</p>
                             {item.discipline_name ? (
                               <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.2 rounded">
                                 <Tag size={9} /> {item.discipline_name}
                               </span>
                             ) : (
                               <span className="block text-[10.5px] font-medium text-slate-400 leading-tight">
                                 Toutes les {terminology.classes.toLowerCase()}
                               </span>
                             )}
                           </td>
                           <td className="px-3 lg:px-4 py-2 whitespace-nowrap">
                             {canEditPrices ? (
                               <button
                                 type="button"
                                 onClick={() => {
                                   setQuickUnitItem(item);
                                   setQuickUnitValue(unit);
                                 }}
                                 className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md border border-indigo-200/80 text-[11px] font-bold transition-colors inline-flex items-center gap-1 cursor-pointer"
                                 title={`Unité : ${unit} — Cliquer pour modifier`}
                               >
                                 <span>{unit}</span>
                                 <Edit2 size={9.5} className="opacity-60" />
                               </button>
                             ) : (
                               <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md text-[11px] font-semibold">
                                 {unit}
                               </span>
                             )}
                           </td>
                           <td className="px-3 lg:px-4 py-2 text-right whitespace-nowrap">
                             <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums ${
                               isService
                                 ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70'
                                 : isLowStock 
                                   ? 'bg-rose-50 text-rose-600 border border-rose-200/70' 
                                   : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                             }`}>
                               {isService ? 'Service' : formatQuantityWithUnit(item.stock_quantity || 0, unit)}
                             </span>
                           </td>
                           <td className="px-3 lg:px-4 py-2 text-right whitespace-nowrap tabular-nums">
                             <span className="text-[13.5px] font-black text-slate-900">
                               {itemCurr === 'USD' ? `$${Number(item.unit_price || 0).toLocaleString()}` : Number(item.unit_price || 0).toLocaleString()}
                             </span>
                             <span className="text-[10px] font-semibold text-slate-400 ml-1">
                               {itemCurr} / {unit}
                             </span>
                           </td>
                           {canEditPrices && (
                             <td className="px-3 lg:px-4 py-2 text-right whitespace-nowrap">
                               <div className="inline-flex items-center justify-end gap-0.5">
                                 <button 
                                   type="button"
                                   onClick={() => { setCatalogFormData({id: item.id, label: item.label, unit_price: item.unit_price.toString(), category: item.category, currency: item.currency || 'HTG', planned_exchange_rate: (item.planned_exchange_rate || 132.50).toString(), stock_quantity: (item.stock_quantity || 0).toString(), low_stock_threshold: (item.low_stock_threshold || 5).toString(), discipline_name: getItemCleanDiscipline(item) || '', unit_measure: unit}); setShowCatalogModal(true); }} 
                                   className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer" 
                                   title="Modifier / Ajuster le prix"
                                 >
                                   <Edit2 size={14} />
                                 </button>
                                 <button 
                                   type="button"
                                   onClick={() => { setDeleteId(item.id); setDeleteType('catalog'); }} 
                                   className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer" 
                                   title="Supprimer"
                                 >
                                   <Trash2 size={14} />
                                 </button>
                               </div>
                             </td>
                           )}
                         </tr>
                       );
                     })}
                     {filteredCatalog.length === 0 && (
                       <tr>
                         <td colSpan={canEditPrices ? 6 : 5} className="py-16 text-center">
                           <AlertCircle size={32} className="mx-auto text-slate-300 mb-2" />
                           <p className="text-slate-500 font-bold text-xs">Aucun article dans cette sélection</p>
                         </td>
                       </tr>
                     )}
                   </tbody>
                 </table>
               </div>

               {/* PAGINATION CATALOGUE */}
               {filteredCatalog.length > 0 && (
                 <TablePagination
                   currentPage={safeCatalogPage}
                   totalItems={filteredCatalog.length}
                   itemsPerPage={catalogPerPage}
                   onPageChange={(page) => setCatalogPage(page)}
                   onItemsPerPageChange={(size) => setCatalogPerPage(size)}
                   itemsPerPageOptions={[10, 25, 50, 100]}
                   itemLabel="articles"
                 />
               )}
             </div>
           )}
        </div>
      )}

       {viewMode === 'inventory' && renderInventoryView()}

      {viewMode === 'pos' && (
        <SuppliesPOS 
          user={user}
          catalog={catalog}
          classes={classes}
          selectedYearId={selectedYearId}
          selectedYearLabel={academicYears.find(y => y.id === selectedYearId)?.label || ''}
          onClose={() => setViewMode('sales')}
          onSuccess={() => {
            setViewMode('sales');
            fetchData();
          }}
        />
      )}

      {/* MODALE CATALOGUE (ÉDITEUR D'ARTICLES) */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-[300] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 md:p-6 animate-in fade-in duration-200">
           <div className="bg-white w-full max-w-2xl lg:max-w-3xl rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[88vh] animate-in zoom-in-95 duration-200">
              
              {/* EN-TÊTE DENSE & ÉLÉGANT (STYLE FEUILLE DE PRÉSENCE / POS) */}
              <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-3">
                   <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center border border-indigo-500/30 shrink-0 shadow-2xs">
                     <Sparkles size={18} className="text-indigo-400" />
                   </div>
                   <div>
                     <div className="flex items-center gap-2">
                       <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-[9px] font-extrabold tracking-wider uppercase">
                         <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                         Économat Scolaire
                       </span>
                       <span className="text-slate-400 text-[10px] hidden sm:inline">• Référentiel Officiel</span>
                     </div>
                     <h3 className="text-sm sm:text-base font-black text-white tracking-tight leading-tight mt-0.5">
                       {catalogFormData.id ? 'Ajuster Tarification & Fiche Article' : 'Nouvel Article au Référentiel'}
                     </h3>
                   </div>
                </div>
                
                <button 
                  type="button"
                  onClick={() => setShowCatalogModal(false)} 
                  className="p-1.5 sm:p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-slate-700"
                  title="Fermer la boîte de dialogue"
                >
                  <X size={18} />
                </button>
              </div>

              {/* CORPS DU FORMULAIRE COMPACT, DENSE ET ERGONOMIQUE */}
              <form onSubmit={handleSaveCatalog} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 flex flex-col justify-between">
                 <div className="space-y-3.5">
                   
                   {/* GROUPE 1 : RÉFÉRENCEMENT & IDENTIFICATION PÉDAGOGIQUE */}
                   <div className="space-y-2.5">
                     <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-500">
                       <Tag size={12} className="text-indigo-600" />
                       <span>Identification & Catégorisation Officielle</span>
                     </div>

                     <div className="space-y-1">
                       <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                         <span className="flex items-center gap-1">
                           <span>Libellé / Désignation de l'Article</span>
                           <span className="text-rose-500 font-black">*</span>
                         </span>
                         <span className="text-[10px] text-slate-400 font-normal">Requis pour l'élève et la caisse</span>
                       </label>
                       <input 
                         required 
                         type="text" 
                         placeholder="Ex: Uniforme Complet (Chemise + Pantalon), Cahier d'Activités 6e AF..." 
                         className="w-full px-3.5 py-2 bg-white text-slate-900 border border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs sm:text-sm font-bold outline-none transition-all shadow-2xs placeholder:text-slate-400 placeholder:font-normal" 
                         value={catalogFormData.label} 
                         onChange={e => setCatalogFormData({...catalogFormData, label: e.target.value})} 
                       />
                     </div>

                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                       {/* Catégorie - Style Pilule Harmonisé Feuille de Présence */}
                       <div className="space-y-1 min-w-0">
                         <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                           <span>Catégorie Économat</span>
                           <span className="text-rose-500 font-black">*</span>
                         </label>
                         <SelectPill
                           options={CATEGORIES.map(c => ({ 
                             value: c, 
                             label: c,
                             icon: c === 'Uniforme' ? Sparkles : c === 'Manuel' ? BookOpen : c === 'Fourniture' ? Package : c === 'Papeterie' ? FileText : c === 'Service' ? CheckCircle : Tag
                           }))}
                           value={catalogFormData.category}
                           onChange={(val) => setCatalogFormData({ ...catalogFormData, category: val })}
                           variant="field"
                           size="sm"
                           colorScheme="indigo"
                           searchable={false}
                           placeholder="Sélectionner une catégorie..."
                           className="w-full"
                         />
                       </div>

                       {/* Discipline - Style Pilule Harmonisé Feuille de Présence */}
                       <div className="space-y-1 min-w-0">
                         <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                           <span>{terminology.class} concernée</span>
                           <span className="text-slate-400 font-normal text-[10px]">(Optionnel)</span>
                         </label>
                         <SelectPill
                           options={[
                             { value: '', label: `Toutes les ${terminology.classes.toLowerCase()} / Général`, icon: Globe },
                             ...disciplinesList.map(disc => ({ value: disc, label: disc, icon: GraduationCap }))
                           ]}
                           value={catalogFormData.discipline_name || ''}
                           onChange={(val) => setCatalogFormData({ ...catalogFormData, discipline_name: val })}
                           variant="field"
                           size="sm"
                           colorScheme="indigo"
                           searchable={disciplinesList.length > 5}
                           searchPlaceholder={`Rechercher une ${terminology.class.toLowerCase()}...`}
                           placeholder={`Filtrer par ${terminology.class.toLowerCase()}...`}
                           className="w-full"
                         />
                       </div>
                     </div>
                   </div>

                   {/* GROUPE 2 : TARIFICATION OFFICIELLE & UNITÉ COMMERCIALE */}
                   <div className="bg-slate-50/70 p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
                     <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-600">
                       <DollarSign size={13} className="text-emerald-600" />
                       <span>Tarification & Unité Commerciale</span>
                     </div>

                     <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-start">
                       {/* Prix Unitaire */}
                       <div className="sm:col-span-1 lg:col-span-4 space-y-1">
                         <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                           <span>Prix Unitaire de Vente</span>
                           <span className="text-rose-500 font-black">*</span>
                         </label>
                         <div className="relative flex items-center">
                           <input 
                             required 
                             type="number" 
                             step="0.01" 
                             min="0"
                             placeholder="0.00"
                             className="w-full pl-3 pr-12 py-1.5 bg-white border border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs sm:text-sm font-black text-slate-900 font-mono outline-none transition-all shadow-2xs" 
                             value={catalogFormData.unit_price} 
                             onChange={e => setCatalogFormData({...catalogFormData, unit_price: e.target.value})} 
                           />
                           <span className="absolute right-2.5 text-[10px] font-black text-slate-500 font-mono pointer-events-none">
                             {catalogFormData.currency || 'HTG'}
                           </span>
                         </div>
                       </div>

                       {/* Devise Officielle (Style Pilule) */}
                       <div className="sm:col-span-1 lg:col-span-3 space-y-1 min-w-0">
                         <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700">
                           Devise Officielle
                         </label>
                         <SelectPill
                           options={[
                             { value: 'HTG', label: 'Gourdes (HTG)', badge: 'G' },
                             { value: 'USD', label: 'Dollars (USD)', badge: '$' }
                           ]}
                           value={catalogFormData.currency || 'HTG'}
                           onChange={(val) => setCatalogFormData({ ...catalogFormData, currency: val })}
                           variant="field"
                           size="sm"
                           colorScheme="indigo"
                           searchable={false}
                           className="w-full"
                         />
                       </div>

                       {/* Champ Unité de mesure (ex: pièces, kg, litres, packs...) */}
                       <div className="sm:col-span-2 lg:col-span-5 space-y-1 min-w-0">
                         <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                           <span className="flex items-center gap-1">
                             <span>Unité de mesure</span>
                             <span className="text-rose-500 font-black">*</span>
                           </span>
                           <span className="text-[10px] text-slate-400 font-normal">ex: pièces, kg, litres, packs...</span>
                         </label>
                         <SelectPill
                           options={[
                             ...STANDARD_SUPPLY_UNITS.map(u => ({
                               value: u.value,
                               label: u.label,
                               badge: u.categoryHint
                             })),
                             { value: 'Autre', label: 'Autre (Saisie personnalisée...)', badge: 'Personnalisé' }
                           ]}
                           value={STANDARD_SUPPLY_UNITS.some(u => u.value === catalogFormData.unit_measure) ? catalogFormData.unit_measure : 'Autre'}
                           onChange={(val) => {
                             if (val !== 'Autre') {
                               setCatalogFormData({ ...catalogFormData, unit_measure: val });
                             } else {
                               setCatalogFormData({ ...catalogFormData, unit_measure: '' });
                             }
                           }}
                           variant="field"
                           size="sm"
                           colorScheme="indigo"
                           searchable={true}
                           placeholder="Sélectionner l'unité (pièces, kg, litres, packs...)"
                           className="w-full"
                         />

                         {(!STANDARD_SUPPLY_UNITS.some(u => u.value === catalogFormData.unit_measure)) && (
                           <input
                             autoFocus
                             type="text"
                             placeholder="Préciser l'unité exacte (ex: Sac, Livre, Bidon, Rouleau...)"
                             className="mt-1.5 w-full px-3 py-1.5 bg-white text-slate-900 border border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs font-bold outline-none transition-all shadow-2xs"
                             value={catalogFormData.unit_measure}
                             onChange={e => setCatalogFormData({...catalogFormData, unit_measure: e.target.value})}
                           />
                         )}
                       </div>
                     </div>

                     {/* Taux de Change Planifié (Affiché conditionnellement si USD) */}
                     {catalogFormData.currency === 'USD' && (
                       <div className="pt-2 border-t border-slate-200/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 animate-in fade-in duration-200">
                         <div className="space-y-0.5">
                           <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                             <Coins size={12} className="text-amber-600" />
                             <span>Taux de change budgété (USD vers HTG)</span>
                           </label>
                           <p className="text-[10px] text-slate-400">Permet la conversion automatique lors des encaissements mixtes</p>
                         </div>
                         <div className="relative w-full sm:w-44">
                           <input 
                             required 
                             type="number" 
                             step="0.01" 
                             min="0"
                             className="w-full pl-3 pr-12 py-1.5 bg-white border border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs sm:text-sm font-bold text-slate-900 font-mono outline-none transition-all shadow-2xs" 
                             value={catalogFormData.planned_exchange_rate} 
                             onChange={e => setCatalogFormData({...catalogFormData, planned_exchange_rate: e.target.value})} 
                           />
                           <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-500 font-mono">HTG</span>
                         </div>
                       </div>
                     )}
                   </div>

                   {/* GROUPE 3 : CONTRÔLE DES STOCKS & SEUILS DE VIGILANCE */}
                   <div className="bg-slate-50/70 p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
                     <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-600">
                       <Package size={13} className="text-indigo-600" />
                       <span>Gestion de l'Inventaire & Alertes de Stock</span>
                     </div>

                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                       {/* Quantité en Stock Initial / Actuel */}
                       {(() => {
                         const parsedStock = parseFloat(catalogFormData.stock_quantity);
                         const isStockNegative = !isNaN(parsedStock) && parsedStock < 0;
                         return (
                           <div className="space-y-1">
                             <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                               <span className="flex items-center gap-1">
                                 <span>Quantité en Stock</span>
                                 <span className="text-rose-500 font-black">*</span>
                               </span>
                               <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md">
                                 {catalogFormData.unit_measure || 'Pièce'}
                               </span>
                             </label>
                             <div className="relative flex items-center">
                               <input 
                                 required 
                                 type="number" 
                                 step="any" 
                                 placeholder="0"
                                 className={`w-full pl-3 pr-20 py-1.5 bg-white ${isStockNegative ? "text-rose-900 border-rose-500 ring-2 ring-rose-500/20" : "text-slate-900 border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"} rounded-xl text-xs sm:text-sm font-bold font-mono outline-none transition-all shadow-2xs`} 
                                 value={catalogFormData.stock_quantity} 
                                 onChange={e => setCatalogFormData({...catalogFormData, stock_quantity: e.target.value})} 
                               />
                               <span className="absolute right-2 px-2 py-0.5 bg-slate-100 border border-slate-200 rounded-lg text-[10px] font-bold text-slate-600 truncate max-w-[75px] pointer-events-none">
                                 {catalogFormData.unit_measure || 'Pièce'}
                               </span>
                             </div>
                             {isStockNegative ? (
                               <p className="text-[10px] text-rose-600 font-bold flex items-center gap-1 animate-in fade-in">
                                 <AlertOctagon size={11} className="shrink-0" />
                                 Le stock ne peut pas être négatif ({catalogFormData.stock_quantity})
                               </p>
                             ) : (
                               <p className="text-[10px] text-slate-400">Unités physiquement disponibles à l'économat</p>
                             )}
                           </div>
                         );
                       })()}

                       {/* Seuil Alerte (Stock Bas) */}
                       {(() => {
                         const parsedThresh = parseFloat(catalogFormData.low_stock_threshold);
                         const isThreshNegative = !isNaN(parsedThresh) && parsedThresh < 0;
                         return (
                           <div className="space-y-1">
                             <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-700 flex items-center justify-between">
                               <span className="flex items-center gap-1">
                                 <AlertTriangle size={11} className="text-rose-500" />
                                 <span>Seuil de Réapprovisionnement</span>
                                 <span className="text-rose-500 font-black">*</span>
                               </span>
                               <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-100 px-2 py-0.5 rounded-md">
                                 {catalogFormData.unit_measure || 'Pièce'}
                               </span>
                             </label>
                             <div className="relative flex items-center">
                               <input 
                                 required 
                                 type="number" 
                                 step="any" 
                                 placeholder="5"
                                 className={`w-full pl-3 pr-20 py-1.5 bg-white ${isThreshNegative ? "text-rose-900 border-rose-500 ring-2 ring-rose-500/20" : "text-rose-900 border-rose-200 hover:border-rose-300 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"} rounded-xl text-xs sm:text-sm font-bold font-mono outline-none transition-all shadow-2xs`} 
                                 value={catalogFormData.low_stock_threshold} 
                                 onChange={e => setCatalogFormData({...catalogFormData, low_stock_threshold: e.target.value})} 
                               />
                               <span className="absolute right-2 px-2 py-0.5 bg-rose-50 border border-rose-200 rounded-lg text-[10px] font-bold text-rose-600 truncate max-w-[75px] pointer-events-none">
                                 {catalogFormData.unit_measure || 'Pièce'}
                               </span>
                             </div>
                             {isThreshNegative ? (
                               <p className="text-[10px] text-rose-600 font-bold flex items-center gap-1 animate-in fade-in">
                                 <AlertOctagon size={11} className="shrink-0" />
                                 Le seuil critique ne peut pas être négatif ({catalogFormData.low_stock_threshold})
                               </p>
                             ) : (
                               <p className="text-[10px] text-rose-500/80">Déclenche un signal visuel dès que le stock atteint ce niveau</p>
                             )}
                           </div>
                         );
                       })()}
                     </div>
                   </div>

                 </div>

                 {/* PIED DE FORMULAIRE HARMONISÉ & COMPACT AVEC VALIDATION */}
                 {(() => {
                   const parsedStock = parseFloat(catalogFormData.stock_quantity);
                   const isStockNegative = !isNaN(parsedStock) && parsedStock < 0;
                   const parsedThresh = parseFloat(catalogFormData.low_stock_threshold);
                   const isThreshNegative = !isNaN(parsedThresh) && parsedThresh < 0;
                   const isBlocked = isSubmitting || isStockNegative || isThreshNegative;

                   return (
                     <div className="pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-2.5">
                       <div className="flex items-center gap-2 flex-wrap">
                         <div className="text-[10px] text-slate-400 hidden sm:flex items-center gap-1">
                           <ShieldCheck size={13} className="text-emerald-600" />
                           <span>Enregistrement certifié dans le référentiel de l'établissement</span>
                         </div>

                         {(isStockNegative || isThreshNegative) && (
                           <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                             <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                             <span>Valeur négative interdite ({isStockNegative ? 'Stock' : ''}{isStockNegative && isThreshNegative ? ' & ' : ''}{isThreshNegative ? 'Seuil' : ''})</span>
                           </span>
                         )}
                       </div>

                       <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                         <button 
                           type="button"
                           onClick={() => setShowCatalogModal(false)} 
                           className="w-full sm:w-auto px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all border border-slate-200 cursor-pointer text-center"
                         >
                           Annuler
                         </button>
                         
                         <button 
                           disabled={isBlocked} 
                           type="submit" 
                           className="w-full sm:w-auto px-5 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-98 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-sm shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                         >
                           {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                           <span>{catalogFormData.id ? 'Mettre à Jour la Fiche' : 'Enregistrer au Référentiel'}</span>
                         </button>
                       </div>
                     </div>
                   );
                 })()}
              </form>
           </div>
        </div>
      )}

      {/* MODAL VENTE REMPLACÉ PAR LE POS */}

      {/* APERÇU REÇU THERMIQUE & FICHE DE VENTE MODERNE ET SOUPLE */}
      {printJob && (
        <ModernSaleReceiptModal
          isOpen={!!printJob}
          onClose={() => setPrintJob(null)}
          transactionRef={printJob.transaction_id !== 'Vente Individuelle' ? printJob.transaction_id : (printJob.items[0]?.id?.substring(0, 8).toUpperCase() || 'TX')}
          created_at={printJob.created_at || new Date()}
          student={printJob.student}
          items={printJob.items?.map((it: any) => ({
            id: it.id,
            label: it.description || it.label,
            description: it.description,
            unit_price: (it.total_amount || 0) / (it.quantity || 1),
            quantity: it.quantity || 1,
            currency: it.currency || 'HTG',
            total_amount: it.total_amount
          }))}
          totalAmount={printJob.paid_amount || printJob.total_amount}
          currency="HTG"
          paymentMethod={printJob.payment_method || 'Cash (Comptant)'}
          bankName={printJob.bank_name}
          referenceNumber={printJob.reference_number}
          cashierName={cashierName}
          schoolDetails={schoolDetails}
          academicYearLabel={academicYears.find(y => y.id === selectedYearId)?.label || ''}
        />
      )}

      <style>{`
        @media print {
          body * { visibility: hidden !important; background: white !important; color: black !important; margin: 0 !important; }
          .print\\:hidden { display: none !important; }
          #thermal-supply-receipt { 
            visibility: visible !important;
            position: absolute !important; left: 0 !important; top: 0 !important;
            width: 80mm !important; margin: 0 !important; padding: 5mm !important;
            display: flex !important; flex-direction: column !important; align-items: center !important;
            box-shadow: none !important; border: none !important;
            font-family: 'Courier New', Courier, monospace !important;
            color: black !important;
            page-break-after: always !important;
            break-after: page !important;
          }
          #thermal-supply-receipt * { 
            visibility: visible !important; 
            color: black !important;
            border-color: black !important;
          }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          @page { size: 80mm auto; margin: 0; }
        }
      `}</style>

      <Modal
        isOpen={showMigrateModal}
        onClose={() => { setShowMigrateModal(false); setMigrateSourceId(''); }}
        onConfirm={handleMigrateCatalog}
        isLoading={isMigrating}
        title="Migration du Catalogue"
        confirmLabel="Migrer le catalogue"
        type="info"
      >
        <div className="space-y-4 mt-4 text-left">
          <p className="text-sm text-gray-600">
            Sélectionnez l'année scolaire source depuis laquelle vous souhaitez copier le catalogue vers la session actuelle :
          </p>
          <SelectPill
            options={[
              { value: '', label: 'Choisir une session source...' },
              ...academicYears.filter(y => y.id !== selectedYearId).map(y => ({
                value: y.id,
                label: `${y.label} ${y.is_active ? '(Active)' : ''}`
              }))
            ]}
            value={migrateSourceId}
            onChange={(val) => setMigrateSourceId(val)}
            placeholder="Choisir une session source..."
            variant="field"
            size="md"
            colorScheme="indigo"
            className="w-full"
          />
        </div>
      </Modal>

      <Modal isOpen={!!deleteId} onClose={() => setDeleteId(null)} onConfirm={performDelete} type="danger" title="Confirmation" message={deleteType === 'catalog' ? "Voulez-vous retirer cet article du catalogue ? Cela n'effacera pas les ventes passées mais bloquera les futures." : "Voulez-vous annuler ce dossier de vente ?"} />
      {/* MODALE DE RÉAPPROVISIONNEMENT & COMMANDES FOURNISSEURS */}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-[1000] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 md:p-6 animate-in fade-in duration-200">
          <div className={`bg-white w-full ${purchaseMode === 'batch' ? 'max-w-4xl lg:max-w-5xl' : 'max-w-2xl sm:max-w-3xl lg:max-w-4xl'} rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[88vh] animate-in zoom-in-95 duration-200 transition-all`}>
            
            {/* EN-TÊTE DENSE & HARMONISÉ (STYLE FEUILLE DE PRÉSENCE / POS) */}
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0 gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center border border-indigo-500/30 shrink-0 shadow-2xs">
                  <Truck size={18} className="text-indigo-400" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-[9px] font-extrabold tracking-wider uppercase">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Économat Scolaire
                    </span>
                    <span className="text-slate-400 text-[10px] hidden sm:inline">• Bon d'Entrée & Réapprovisionnement</span>
                  </div>
                  <h3 className="text-sm sm:text-base font-black text-white tracking-tight leading-tight mt-0.5 truncate">
                    {purchaseMode === 'single' ? "Réapprovisionnement d'Article" : "Bon de Commande Fournisseur Groupé"}
                  </h3>
                </div>
              </div>
              
              <div className="flex items-center gap-2 shrink-0">
                {/* SÉLECTEUR DE MODE EN PILULES */}
                <div className="flex items-center bg-slate-800/90 p-0.5 sm:p-1 rounded-xl border border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => setPurchaseMode('single')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${purchaseMode === 'single' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
                  >
                    Unitaire
                  </button>
                  <button
                    type="button"
                    onClick={() => setPurchaseMode('batch')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${purchaseMode === 'batch' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
                  >
                    En Lot
                  </button>
                </div>

                <button 
                  type="button"
                  onClick={() => setShowPurchaseModal(false)} 
                  className="p-1.5 sm:p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-slate-700"
                  title="Fermer la boîte de dialogue"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* FORMULAIRE UNITAIRE HARMONISÉ */}
            {purchaseMode === 'single' ? (
              <form onSubmit={handleRecordPurchase} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 sm:space-y-3.5 flex flex-col justify-between">
                <div className="space-y-3 sm:space-y-3.5">
                  
                  {/* GROUPE 1 : ARTICLE AU RÉFÉRENTIEL */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      <span className="flex items-center gap-1">
                        <Package size={12} className="text-indigo-600" />
                        <span>Article du Référentiel à Réapprovisionner</span>
                        <span className="text-rose-500 font-black">*</span>
                      </span>
                      {purchaseFormData.item_id && (() => {
                        const sel = catalog.find(i => i.id === purchaseFormData.item_id);
                        if (!sel) return null;
                        const qty = sel.stock_quantity || 0;
                        const low = sel.low_stock_threshold || 5;
                        const isLow = qty <= low;
                        return (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${isLow ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                            Stock actuel : <strong className="font-mono font-black">{qty}</strong> {getItemUnitMeasure(sel)}
                          </span>
                        );
                      })()}
                    </div>
                    <SelectPill
                      options={[
                        { value: '', label: 'Sélectionner un article du référentiel...' },
                        ...catalog.map(item => ({
                          value: item.id,
                          label: item.label,
                          badge: `${item.stock_quantity || 0} ${getItemUnitMeasure(item)}`,
                          badgeColor: (item.stock_quantity || 0) <= (item.low_stock_threshold || 5) ? 'bg-rose-100 text-rose-800 border-rose-300' : 'bg-slate-100 text-slate-700 border-slate-200',
                          description: `${item.category} • Prix Vente: ${(item.unit_price || 0).toLocaleString()} ${item.currency || 'HTG'}`,
                          icon: item.category === 'Uniforme' ? Sparkles : item.category === 'Manuel' ? BookOpen : item.category === 'Fourniture' ? Package : item.category === 'Papeterie' ? FileText : item.category === 'Service' ? CheckCircle : Tag
                        }))
                      ]}
                      value={purchaseFormData.item_id}
                      onChange={(val) => handleSelectPurchaseItem(val)}
                      placeholder="Sélectionner un article du référentiel..."
                      variant="field"
                      size="sm"
                      colorScheme="indigo"
                      searchable={catalog.length > 5}
                      className="w-full"
                    />
                  </div>

                  {/* GROUPE 2 : PARTENAIRE FOURNISSEUR & DATE */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Fournisseur */}
                    <div className="space-y-1">
                      <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Building2 size={12} className="text-indigo-600" />
                          <span>Fournisseur Agréé / Partenaire</span>
                          <span className="text-rose-500 font-black">*</span>
                        </span>
                      </label>
                      <SelectPill
                        options={Array.from(new Set([
                          ...knownSuppliers,
                          ...(purchaseFormData.supplier ? [purchaseFormData.supplier] : [])
                        ])).map(s => ({ value: s, label: s, icon: Building2 }))}
                        value={purchaseFormData.supplier}
                        onChange={(val) => setPurchaseFormData({ ...purchaseFormData, supplier: val })}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        searchable={true}
                        allowCustom={true}
                        customActionLabel={(query) => `Utiliser "${query}"`}
                        searchPlaceholder="Rechercher ou saisir un fournisseur..."
                        placeholder="Sélectionner ou saisir un fournisseur..."
                        className="w-full"
                      />
                    </div>

                    {/* Date d'Entrée & Décaissement */}
                    <div className="space-y-1">
                      <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                        <Calendar size={12} className="text-indigo-600" />
                        <span>Date d'Entrée & Décaissement</span>
                      </label>
                      <DatePickerPill
                        selectedDate={purchaseFormData.date}
                        onSelectDate={(d) => setPurchaseFormData({ ...purchaseFormData, date: d })}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        className="w-full"
                      />
                    </div>
                  </div>

                  {/* GROUPE 3 : TARIFICATION, QUANTITÉS & MARGE */}
                  {(() => {
                    const selectedRestockItem = catalog.find(i => i.id === purchaseFormData.item_id);
                    const selectedRestockUnit = selectedRestockItem ? getItemUnitMeasure(selectedRestockItem) : 'Unités';

                    // Validation en temps réel
                    const parsedQty = parseFloat(purchaseFormData.quantity);
                    const isQtyNegative = !isNaN(parsedQty) && parsedQty < 0;
                    const isQtyZero = !isNaN(parsedQty) && parsedQty === 0;
                    const isQtyInvalid = isNaN(parsedQty) || parsedQty <= 0;

                    const parsedCost = parseFloat(purchaseFormData.unit_cost);
                    const isCostNegative = !isNaN(parsedCost) && parsedCost < 0;

                    const currentStock = selectedRestockItem?.stock_quantity ?? 0;
                    const defaultThreshold = selectedRestockItem?.low_stock_threshold ?? 5;
                    const parsedNewThreshold = parseFloat(newThresholdInPurchase);
                    const effectiveThreshold = updateThresholdInPurchase ? parsedNewThreshold : defaultThreshold;

                    const isThresholdNegative = updateThresholdInPurchase && !isNaN(parsedNewThreshold) && parsedNewThreshold < 0;
                    const isThresholdEmpty = updateThresholdInPurchase && newThresholdInPurchase.trim() === '';
                    const isThresholdStrictlyIncoherent = isThresholdNegative || (updateThresholdInPurchase && (isThresholdEmpty || isNaN(parsedNewThreshold)));

                    const projectedStock = isQtyInvalid ? currentStock : currentStock + parsedQty;
                    const isThresholdExceedingProjected = !isQtyInvalid && !isNaN(effectiveThreshold) && effectiveThreshold >= projectedStock;
                    const isProjectedStockBelowThreshold = !isQtyInvalid && !isNaN(effectiveThreshold) && projectedStock <= effectiveThreshold;

                    return (
                      <div className="bg-slate-50/80 p-3 sm:p-3.5 rounded-2xl border border-slate-200/90 space-y-2.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-600">
                            <DollarSign size={13} className="text-emerald-600 shrink-0" />
                            <span>Tarification d'Acquisition & Contrôle de Marge</span>
                          </div>
                          <span className="text-[9px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md uppercase tracking-wider shrink-0 shadow-2xs">
                            Devise : HTG (Gourdes)
                          </span>
                        </div>

                        {/* Grille responsive et parfaitement alignée des 3 textboxes */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 items-end">
                          {/* Coût Unitaire d'Achat */}
                          <div className="flex flex-col space-y-1">
                            <div className="h-6 flex items-center justify-between gap-1">
                              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 truncate" title="Coût Unitaire d'Achat">
                                Coût Achat Unit. <span className="text-rose-500 font-black">*</span>
                              </span>
                              {selectedRestockItem && (
                                <span className="text-[9px] font-bold text-slate-500 bg-slate-100/90 border border-slate-200/80 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap" title={`Unité : ${selectedRestockUnit}`}>
                                  / {selectedRestockUnit}
                                </span>
                              )}
                            </div>
                            <div className="relative flex items-center w-full">
                              <input 
                                required
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                className={`w-full h-10 pl-3 pr-14 bg-white border ${isCostNegative ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : 'border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-slate-900'} rounded-xl text-xs sm:text-sm font-black font-mono outline-none transition-all shadow-2xs`}
                                value={purchaseFormData.unit_cost}
                                onChange={(e) => setPurchaseFormData({ ...purchaseFormData, unit_cost: e.target.value })}
                              />
                              <span className="absolute right-2 px-2 py-1 bg-slate-100/90 border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 font-mono pointer-events-none shadow-2xs">
                                HTG
                              </span>
                            </div>
                            {isCostNegative && (
                              <span className="text-[10px] font-bold text-rose-600 flex items-center gap-1 mt-0.5 animate-in fade-in">
                                <AlertCircle size={11} className="shrink-0" />
                                Coût négatif interdit
                              </span>
                            )}
                          </div>

                          {/* Quantité Réceptionnée */}
                          <div className="flex flex-col space-y-1">
                            <div className="h-6 flex items-center justify-between gap-1">
                              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 truncate" title="Quantité Réceptionnée">
                                Qté Réceptionnée <span className="text-rose-500 font-black">*</span>
                              </span>
                              {selectedRestockItem && (
                                <span className="text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap shadow-2xs" title={`Unité de mesure : ${selectedRestockUnit}`}>
                                  {selectedRestockUnit}
                                </span>
                              )}
                            </div>
                            <div className="relative flex items-center w-full">
                              <input 
                                required
                                type="number"
                                min="0.01"
                                step="any"
                                placeholder="10"
                                className={`w-full h-10 pl-3 pr-24 bg-white border ${isQtyNegative ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : isQtyZero ? 'border-amber-400 ring-2 ring-amber-400/20 text-amber-900' : 'border-slate-200 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-slate-900'} rounded-xl text-xs sm:text-sm font-black font-mono outline-none transition-all shadow-2xs`}
                                value={purchaseFormData.quantity}
                                onChange={(e) => setPurchaseFormData({ ...purchaseFormData, quantity: e.target.value })}
                              />
                              <div className="absolute right-2 px-2 py-1 bg-indigo-50 border border-indigo-200/80 rounded-lg text-[10px] font-black text-indigo-700 pointer-events-none flex items-center gap-1 max-w-[95px] shadow-2xs">
                                <Package size={11} className="text-indigo-600 shrink-0" />
                                <span className="truncate" title={selectedRestockUnit}>
                                  {selectedRestockUnit}
                                </span>
                              </div>
                            </div>
                            {isQtyNegative && (
                              <span className="text-[10px] font-bold text-rose-600 flex items-center gap-1 mt-0.5 animate-in fade-in">
                                <AlertCircle size={11} className="shrink-0" />
                                Quantité négative interdite ({purchaseFormData.quantity})
                              </span>
                            )}
                            {isQtyZero && (
                              <span className="text-[10px] font-bold text-amber-600 flex items-center gap-1 mt-0.5 animate-in fade-in">
                                <AlertTriangle size={11} className="shrink-0" />
                                Quantité &gt; 0 obligatoire
                              </span>
                            )}
                          </div>

                          {/* Prix de Vente Élèves (Actuel au Catalogue) */}
                          <div className="flex flex-col space-y-1">
                            <div className="h-6 flex items-center justify-between gap-1">
                              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 truncate" title="Prix de Cession Élève">
                                Prix Cession Élève
                              </span>
                              <span className="text-[9px] font-semibold text-slate-400 bg-slate-100/80 border border-slate-200/60 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                Référentiel
                              </span>
                            </div>
                            <div className="relative flex items-center w-full">
                              <input 
                                disabled
                                type="text"
                                className="w-full h-10 pl-3 pr-14 bg-slate-100/80 border border-slate-200 rounded-xl text-xs sm:text-sm font-black font-mono text-slate-600 cursor-not-allowed shadow-2xs select-none"
                                value={(selectedRestockItem?.unit_price || 0).toLocaleString()}
                              />
                              <span className="absolute right-2 px-2 py-1 bg-slate-200/80 border border-slate-300/80 rounded-lg text-[10px] font-black text-slate-500 font-mono pointer-events-none shadow-2xs">
                                HTG
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Analyse de Marge en Temps Réel */}
                        {selectedRestockItem && (() => {
                          const sell = selectedRestockItem.unit_price || 0;
                          const buy = parseFloat(purchaseFormData.unit_cost) || 0;
                          const qty = parseFloat(purchaseFormData.quantity) || 0;
                          const unitMargin = sell - buy;
                          const totalMargin = unitMargin * qty;
                          const pct = buy > 0 ? ((unitMargin / buy) * 100).toFixed(1) : '0';
                          const isProfitable = unitMargin >= 0;
                          return (
                            <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-[11px] text-slate-600 font-bold">Marge brute d'exploitation :</span>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-black shadow-2xs ${isProfitable ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                                  {isProfitable ? '+' : ''}{unitMargin.toLocaleString()} HTG / {selectedRestockUnit} ({pct}%)
                                </span>
                                {qty > 1 && (
                                  <span className="text-[10px] text-slate-500 font-medium">
                                    Total : <strong className={`font-mono ${isProfitable ? 'text-emerald-700' : 'text-rose-700'}`}>{isProfitable ? '+' : ''}{totalMargin.toLocaleString()} HTG</strong>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {/* CONTRÔLE DE COHÉRENCE DU SEUIL DE STOCK CRITIQUE */}
                        {selectedRestockItem && (
                          <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                            <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-600">
                              <span className="flex items-center gap-1">
                                <Package size={12} className="text-indigo-600" />
                                <span>Contrôle de Cohérence Stock & Seuil d'Alerte</span>
                              </span>
                              <span className="text-[10px] font-mono font-bold text-slate-500">
                                Seuil d'alerte : {effectiveThreshold} {selectedRestockUnit}
                              </span>
                            </div>

                            {/* Baromètre de Projection du Stock */}
                            <div className="grid grid-cols-3 gap-2 p-2 bg-white/90 border border-slate-200/90 rounded-xl text-center shadow-2xs">
                              <div className="flex flex-col items-center">
                                <span className="text-[9px] font-bold text-slate-400 uppercase">Stock Actuel</span>
                                <span className="text-xs sm:text-sm font-mono font-black text-slate-700">
                                  {currentStock} <span className="text-[10px] font-sans font-medium text-slate-500">{selectedRestockUnit}</span>
                                </span>
                              </div>
                              <div className="flex flex-col items-center border-x border-slate-100">
                                <span className="text-[9px] font-bold text-indigo-500 uppercase">Entrée Prévue</span>
                                <span className={`text-xs sm:text-sm font-mono font-black ${isQtyNegative ? 'text-rose-600' : 'text-indigo-600'}`}>
                                  {isQtyNegative ? parsedQty : `+${isQtyInvalid ? 0 : parsedQty}`} <span className="text-[10px] font-sans font-medium text-indigo-400">{selectedRestockUnit}</span>
                                </span>
                              </div>
                              <div className="flex flex-col items-center">
                                <span className="text-[9px] font-bold text-slate-400 uppercase">Stock Projeté</span>
                                <span className={`text-xs sm:text-sm font-mono font-black ${isProjectedStockBelowThreshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                                  {projectedStock} <span className="text-[10px] font-sans font-medium text-slate-500">{selectedRestockUnit}</span>
                                </span>
                              </div>
                            </div>

                            {/* Alertes de cohérence en temps réel */}
                            {isQtyNegative && (
                              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-900 animate-in fade-in">
                                <AlertOctagon size={15} className="text-rose-600 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="font-bold">Validation bloquée : </strong>
                                  La quantité entrée est négative ({purchaseFormData.quantity}). Un réapprovisionnement ne peut être qu'un apport positif de stock.
                                </div>
                              </div>
                            )}

                            {isThresholdStrictlyIncoherent && (
                              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-900 animate-in fade-in">
                                <AlertOctagon size={15} className="text-rose-600 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="font-bold">Incohérence critique bloquante : </strong>
                                  Le seuil de réapprovisionnement ne peut pas être négatif ({newThresholdInPurchase}). Veuillez saisir une valeur &ge; 0 pour débloquer la validation.
                                </div>
                              </div>
                            )}

                            {!isQtyInvalid && !isThresholdStrictlyIncoherent && isThresholdExceedingProjected && (
                              <div className="p-2.5 bg-amber-50 border border-amber-200/90 rounded-xl flex items-start gap-2 text-xs text-amber-900 animate-in fade-in">
                                <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="font-bold">Avertissement de cohérence : </strong>
                                  Le stock après entrée ({projectedStock} {selectedRestockUnit}) restera inférieur ou égal au seuil critique d'alerte ({effectiveThreshold} {selectedRestockUnit}). L'article demeurera en alerte de réapprovisionnement.
                                </div>
                              </div>
                            )}

                            {!isQtyInvalid && !isThresholdStrictlyIncoherent && !isThresholdExceedingProjected && (
                              <div className="p-2 bg-emerald-50 border border-emerald-200/80 rounded-xl flex items-center gap-2 text-xs text-emerald-900 animate-in fade-in">
                                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                                <div>
                                  <span className="font-bold">Niveau de stock sécurisé : </span> Le stock projeté ({projectedStock} {selectedRestockUnit}) dépasse le seuil critique ({effectiveThreshold} {selectedRestockUnit}).
                                </div>
                              </div>
                            )}

                            {/* Ajustement du seuil de stock critique directement depuis le réapprovisionnement */}
                            <div className="pt-1.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                              <label className="flex items-center gap-2 cursor-pointer select-none">
                                <input 
                                  type="checkbox" 
                                  checked={updateThresholdInPurchase} 
                                  onChange={e => {
                                    setUpdateThresholdInPurchase(e.target.checked);
                                    if (e.target.checked && (!newThresholdInPurchase || newThresholdInPurchase === '0')) {
                                      setNewThresholdInPurchase(selectedRestockItem?.low_stock_threshold !== undefined ? selectedRestockItem.low_stock_threshold.toString() : '5');
                                    }
                                  }}
                                  className="w-4 h-4 text-indigo-600 rounded-md border-slate-300 focus:ring-indigo-500 cursor-pointer"
                                />
                                <span className="text-[11px] font-bold text-slate-700">
                                  Ajuster le seuil de stock critique pour cet article
                                </span>
                              </label>
                              {updateThresholdInPurchase && (
                                <div className="relative w-full sm:w-44 flex items-center animate-in fade-in duration-200">
                                  <input 
                                    type="number" 
                                    step="any" 
                                    min="0" 
                                    placeholder="Seuil..."
                                    className={`w-full pl-3 pr-16 py-1 bg-white border ${isThresholdNegative ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : 'border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 text-slate-900'} rounded-xl text-xs font-bold font-mono outline-none shadow-2xs`}
                                    value={newThresholdInPurchase}
                                    onChange={e => setNewThresholdInPurchase(e.target.value)}
                                  />
                                  <span className="absolute right-2 px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-[9px] font-bold text-slate-600 truncate max-w-[55px] pointer-events-none">
                                    {selectedRestockUnit}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Ajustement Optionnel du Prix de Vente Élèves si habilité */}
                        {canEditPrices && purchaseFormData.item_id && (
                          <div className="pt-2 border-t border-slate-200/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                            <label className="flex items-center gap-2 cursor-pointer select-none">
                              <input 
                                type="checkbox" 
                                checked={updateCatalogPriceInPurchase} 
                                onChange={e => {
                                  if (e.target.checked && selectedRestockItem?.unit_price) {
                                    setNewSellingPriceInPurchase(selectedRestockItem.unit_price.toString());
                                  }
                                  setUpdateCatalogPriceInPurchase(e.target.checked);
                                }}
                                className="w-4 h-4 text-indigo-600 rounded-md border-slate-300 focus:ring-indigo-500 cursor-pointer"
                              />
                              <span className="text-[11px] font-bold text-slate-700">
                                Ajuster simultanément le prix de cession au référentiel
                              </span>
                            </label>
                            {updateCatalogPriceInPurchase && (
                              <div className="relative w-full sm:w-44 flex items-center animate-in fade-in duration-200">
                                <input 
                                  type="number" 
                                  step="0.01" 
                                  min="0" 
                                  placeholder="Nouveau prix..."
                                  className="w-full pl-3 pr-10 py-1 bg-white border border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs font-bold font-mono text-slate-900 outline-none shadow-2xs"
                                  value={newSellingPriceInPurchase}
                                  onChange={e => setNewSellingPriceInPurchase(e.target.value)}
                                />
                                <span className="absolute right-2.5 text-[10px] font-bold text-slate-500 font-mono">HTG</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* GROUPE 4 : BANDEAU SORTIE DE CAISSE */}
                  <div className="bg-gradient-to-br from-rose-50/90 via-slate-50 to-amber-50/40 p-3 sm:p-3.5 rounded-2xl border border-rose-200/80 shadow-2xs flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-rose-950">
                          Imputation Budgétaire • Décaissement Immédiat
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-medium">
                        {(parseInt(purchaseFormData.quantity) || 0).toLocaleString()} unité(s) × {(parseFloat(purchaseFormData.unit_cost) || 0).toLocaleString()} HTG
                      </p>
                    </div>
                    
                    <div className="text-right shrink-0">
                      <div className="text-lg sm:text-xl font-black font-mono text-rose-700 tracking-tight flex items-baseline gap-1">
                        <span>-{((parseInt(purchaseFormData.quantity) || 0) * (parseFloat(purchaseFormData.unit_cost) || 0)).toLocaleString()}</span>
                        <span className="text-xs font-bold font-sans text-rose-900">HTG</span>
                      </div>
                    </div>
                  </div>

                  {/* GROUPE 5 : TABLEAU RÉCAPITULATIF DES 5 DERNIERS MOUVEMENTS DE STOCK POUR L'ARTICLE SÉLECTIONNÉ */}
                  <div className="bg-slate-50/75 border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 space-y-2.5 shadow-2xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center border border-indigo-500/20 shrink-0">
                          <History size={13} className="text-indigo-600" />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-slate-800">
                            Historique des 5 Derniers Mouvements
                          </h4>
                          {selectedRestockItemGlobal && (
                            <span className="px-1.5 py-0.5 rounded-md bg-indigo-100/90 text-indigo-800 border border-indigo-200/70 text-[9px] font-extrabold font-mono">
                              {recentStockMovements.length} / 5 enregistrés
                            </span>
                          )}
                        </div>
                      </div>

                      {selectedRestockItemGlobal && (
                        <div className="text-[10px] sm:text-[11px] font-medium text-slate-500 flex items-center gap-1.5 self-start sm:self-auto flex-wrap">
                          <span>Article :</span>
                          <span className="font-bold text-slate-900 bg-white px-2 py-0.5 rounded-lg border border-slate-200 shadow-2xs">
                            {selectedRestockItemGlobal.label}
                          </span>
                          <span className="text-slate-400">•</span>
                          <span>Stock actuel :</span>
                          <span className="font-mono font-bold text-slate-900 bg-white px-1.5 py-0.5 rounded-lg border border-slate-200">
                            {selectedRestockItemGlobal.stock_quantity ?? 0} {getItemUnitMeasure(selectedRestockItemGlobal)}
                          </span>
                        </div>
                      )}
                    </div>

                    {!selectedRestockItemGlobal ? (
                      <div className="py-4 px-3 text-center bg-white/80 rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs flex flex-col items-center justify-center gap-1">
                        <Package size={20} className="text-slate-300" />
                        <p className="font-semibold text-slate-600 text-[11px]">Aucun article sélectionné</p>
                        <p className="text-[10px] text-slate-400">Sélectionnez un article dans la liste déroulante ci-dessus pour consulter l'historique de ses mouvements.</p>
                      </div>
                    ) : recentStockMovements.length === 0 ? (
                      <div className="py-4 px-3 text-center bg-white/90 rounded-xl border border-slate-200/80 text-slate-500 text-xs space-y-1">
                        <History size={20} className="mx-auto text-slate-300" />
                        <p className="font-bold text-slate-700 text-[11px]">Aucun mouvement de stock antérieur pour « {selectedRestockItemGlobal.label} »</p>
                        <p className="text-[10px] text-slate-400 max-w-md mx-auto">
                          Cet article n'a encore fait l'objet d'aucune réception, vente aux élèves ou régularisation inventaire. La validation de ce bon d'entrée constituera son premier mouvement.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-100/90 text-[10px] font-black text-slate-600 uppercase tracking-wider border-b border-slate-200/80">
                              <th className="px-3 py-2">Date & Heure</th>
                              <th className="px-3 py-2">Type de Flux</th>
                              <th className="px-3 py-2 text-right">Quantité</th>
                              <th className="px-3 py-2">Tiers / Bénéficiaire / Motif</th>
                              <th className="px-3 py-2 text-right">Impact Financier</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {recentStockMovements.map((mov) => {
                              const isEntry = mov.type === 'IN';
                              const isExit = mov.type === 'OUT';
                              const isAdj = mov.type === 'ADJUSTMENT';

                              return (
                                <tr key={mov.id} className="hover:bg-slate-50/70 transition-colors">
                                  {/* Date & Heure */}
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <div className="flex items-center gap-1.5">
                                      <Calendar size={12} className="text-slate-400 shrink-0" />
                                      <span className="font-bold text-slate-800 text-[11px]">{mov.dateFormatted}</span>
                                      {mov.timeFormatted && (
                                        <span className="text-[10px] text-slate-400 font-mono">({mov.timeFormatted})</span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Type de flux */}
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                                      isEntry
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : isExit
                                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}>
                                      {isEntry && <ArrowDownLeft size={10} className="text-emerald-600 shrink-0" />}
                                      {isExit && <ArrowUpRight size={10} className="text-rose-600 shrink-0" />}
                                      {isAdj && <SlidersHorizontal size={10} className="text-amber-600 shrink-0" />}
                                      <span>{mov.typeLabel}</span>
                                    </span>
                                  </td>

                                  {/* Quantité & unité */}
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    <span className={`font-mono font-black text-xs ${
                                      isEntry
                                        ? 'text-emerald-700'
                                        : isExit
                                        ? 'text-rose-700'
                                        : mov.quantity >= 0
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                    }`}>
                                      {mov.formattedQuantity}
                                    </span>
                                  </td>

                                  {/* Tiers / Bénéficiaire / Motif */}
                                  <td className="px-3 py-2">
                                    <div className="flex flex-col min-w-0 max-w-[190px] sm:max-w-[240px]">
                                      <span className="font-bold text-slate-800 text-[11px] truncate" title={mov.partnerOrBeneficiary}>
                                        {mov.partnerOrBeneficiary}
                                      </span>
                                      {mov.subDetail && (
                                        <span className="text-[9px] text-slate-400 truncate font-medium" title={mov.subDetail}>
                                          {mov.subDetail}
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Impact financier */}
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    {mov.amountFormatted ? (
                                      <div className="flex flex-col items-end">
                                        <span className={`font-mono font-black text-[11px] ${isEntry ? 'text-rose-700' : 'text-emerald-700'}`}>
                                          {isEntry ? `-${mov.amountFormatted}` : `+${mov.amountFormatted}`}
                                        </span>
                                        <span className="text-[9px] text-slate-400 font-medium">
                                          {isEntry ? 'Décaissement' : 'Vente / Encaissement'}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-slate-400 font-mono">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                </div>

                {/* PIED DU FORMULAIRE UNITAIRE AVEC VALIDATION EN TEMPS RÉEL */}
                {(() => {
                  const parsedPurchaseQty = parseFloat(purchaseFormData.quantity);
                  const isPurchaseQtyNegative = !isNaN(parsedPurchaseQty) && parsedPurchaseQty < 0;
                  const isPurchaseQtyInvalid = isNaN(parsedPurchaseQty) || parsedPurchaseQty <= 0;
                  const isPurchaseCostNegative = parseFloat(purchaseFormData.unit_cost) < 0;

                  const parsedThreshVal = parseFloat(newThresholdInPurchase);
                  const isPurchaseThresholdNegative = updateThresholdInPurchase && !isNaN(parsedThreshVal) && parsedThreshVal < 0;
                  const isPurchaseThresholdInvalid = updateThresholdInPurchase && (isNaN(parsedThreshVal) || newThresholdInPurchase.trim() === '' || parsedThreshVal < 0);

                  const isSingleRestockBlocked = isSubmitting || !purchaseFormData.item_id || !purchaseFormData.supplier.trim() || isPurchaseQtyInvalid || isPurchaseCostNegative || isPurchaseThresholdInvalid;

                  return (
                    <div className="pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="text-[10px] text-slate-400 hidden sm:flex items-center gap-1">
                          <ShieldCheck size={13} className="text-emerald-600" />
                          <span>Mise à jour immédiate du stock et inscription au journal des dépenses</span>
                        </div>

                        {/* Badges d'invalidation en temps réel */}
                        {isPurchaseQtyNegative && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                            <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                            <span>Quantité négative interdite</span>
                          </span>
                        )}
                        {isPurchaseThresholdNegative && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                            <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                            <span>Seuil critique négatif interdit</span>
                          </span>
                        )}
                        {isPurchaseCostNegative && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                            <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                            <span>Coût d'achat négatif</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                        <button 
                          type="button"
                          onClick={() => setShowPurchaseModal(false)} 
                          className="w-full sm:w-auto px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all border border-slate-200 cursor-pointer text-center"
                        >
                          Annuler
                        </button>
                        
                        <button 
                          disabled={isSingleRestockBlocked} 
                          type="submit" 
                          className="w-full sm:w-auto px-5 py-2 bg-slate-900 hover:bg-slate-800 active:scale-98 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-sm shadow-slate-900/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                          <span>Valider le Bon d'Entrée</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </form>
            ) : (
              /* FORMULAIRE GROUPÉ / BON DE COMMANDE FOURNISSEUR HARMONISÉ */
              <form onSubmit={handleRecordBatchPurchase} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 sm:space-y-3.5 flex flex-col justify-between">
                <div className="space-y-3 sm:space-y-3.5">
                  
                  {/* EN-TÊTE FOURNISSEUR & DATE DE COMMANDE GROUPÉE */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                        <Building2 size={12} className="text-indigo-600" />
                        <span>Fournisseur du Lot</span>
                        <span className="text-rose-500 font-black">*</span>
                      </label>
                      <SelectPill
                        options={Array.from(new Set([
                          ...knownSuppliers,
                          ...(batchSupplier ? [batchSupplier] : [])
                        ])).map(s => ({ value: s, label: s, icon: Building2 }))}
                        value={batchSupplier}
                        onChange={(val) => setBatchSupplier(val)}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        searchable={true}
                        allowCustom={true}
                        customActionLabel={(query) => `Utiliser "${query}"`}
                        searchPlaceholder="Rechercher ou saisir un fournisseur..."
                        placeholder="Sélectionner ou saisir le fournisseur du lot..."
                        className="w-full"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                        <Calendar size={12} className="text-indigo-600" />
                        <span>Date de Commande</span>
                      </label>
                      <DatePickerPill
                        selectedDate={batchDate}
                        onSelectDate={(d) => setBatchDate(d)}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        className="w-full"
                      />
                    </div>
                  </div>

                  {/* BARRE D'ACTIONS DU LOT */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-600">
                      <Layers size={13} className="text-indigo-600" />
                      <span>Articles du Bon de Commande ({batchItems.length})</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleFillLowStockBatch}
                        className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-95 shadow-2xs"
                        title="Importer tous les articles physiques sous leur seuil d'alerte"
                      >
                        <AlertTriangle size={12} className="text-amber-600" />
                        <span>Importer Stocks Bas ({lowStockEligibleItems.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBatchItems([...batchItems, { item_id: '', quantity: '10', unit_cost: '' }])}
                        className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-95 shadow-2xs"
                      >
                        <Plus size={12} className="text-indigo-600" />
                        <span>Ajouter une ligne</span>
                      </button>
                    </div>
                  </div>

                  {/* EN-TÊTE DE COLONNES EXPLICITE SANS LA COLONNE SEUIL (ESPACE OPTIMISÉ POUR L'ARTICLE ET LES CHIFFRES) */}
                  <div className="hidden md:grid md:grid-cols-[minmax(220px,2fr)_100px_115px_115px_135px_36px] gap-2 px-3 py-2 bg-slate-100/90 rounded-xl text-[10px] font-black uppercase tracking-wider text-slate-600 border border-slate-200/90 items-center">
                    {/* Colonne 1: Article */}
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Package size={13} className="text-slate-500 shrink-0" />
                      <span className="truncate">Article Référentiel</span>
                    </div>

                    {/* Colonne 2: Qté en Stock avec Info-bulle */}
                    <div className="text-center">
                      <div 
                        className="group/tip relative inline-flex items-center justify-center gap-1 cursor-help w-full"
                        title="Quantité physique actuellement disponible en réserve dans l'économat scolaire"
                      >
                        <span className="whitespace-nowrap font-black">Qté Stock</span>
                        <Info size={11} className="text-slate-400 group-hover/tip:text-indigo-600 shrink-0 transition-colors" />
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tip:flex flex-col items-center z-50 pointer-events-none w-48 text-center">
                          <div className="bg-slate-900 text-slate-100 text-[11px] font-medium leading-tight py-1.5 px-2.5 rounded-lg shadow-xl border border-slate-700/80">
                            Quantité physique disponible actuellement en stock dans l'économat
                          </div>
                          <div className="w-2 h-2 bg-slate-900 rotate-45 -mt-1 border-r border-b border-slate-700/80" />
                        </div>
                      </div>
                    </div>

                    {/* Colonne 3: Qté à Commander avec Info-bulle */}
                    <div className="text-center">
                      <div 
                        className="group/tip relative inline-flex items-center justify-center gap-1 cursor-help w-full"
                        title="Nombre d'unités à commander auprès du fournisseur pour cette livraison"
                      >
                        <span className="whitespace-nowrap text-indigo-950 font-black">À Commander</span>
                        <Info size={11} className="text-indigo-500 group-hover/tip:text-indigo-700 shrink-0 transition-colors" />
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tip:flex flex-col items-center z-50 pointer-events-none w-48 text-center">
                          <div className="bg-slate-900 text-slate-100 text-[11px] font-medium leading-tight py-1.5 px-2.5 rounded-lg shadow-xl border border-slate-700/80">
                            Volume d'unités à commander auprès du fournisseur partenaire
                          </div>
                          <div className="w-2 h-2 bg-slate-900 rotate-45 -mt-1 border-r border-b border-slate-700/80" />
                        </div>
                      </div>
                    </div>

                    {/* Colonne 4: Prix Achat Unit. avec Info-bulle */}
                    <div className="text-center">
                      <div 
                        className="group/tip relative inline-flex items-center justify-center gap-1 cursor-help w-full"
                        title="Prix d'achat unitaire négocié auprès du fournisseur en Gourdes HTG"
                      >
                        <span className="whitespace-nowrap font-black">Prix Unit.</span>
                        <Info size={11} className="text-slate-400 group-hover/tip:text-indigo-600 shrink-0 transition-colors" />
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tip:flex flex-col items-center z-50 pointer-events-none w-48 text-center">
                          <div className="bg-slate-900 text-slate-100 text-[11px] font-medium leading-tight py-1.5 px-2.5 rounded-lg shadow-xl border border-slate-700/80">
                            Prix d'achat unitaire négocié avec le fournisseur (HTG)
                          </div>
                          <div className="w-2 h-2 bg-slate-900 rotate-45 -mt-1 border-r border-b border-slate-700/80" />
                        </div>
                      </div>
                    </div>

                    {/* Colonne 5: Total Décaissement avec Info-bulle */}
                    <div className="text-right pr-2">
                      <div 
                        className="group/tip relative inline-flex items-center justify-end gap-1 cursor-help w-full"
                        title="Montant total décaissé pour cette ligne (Qté commandée × Coût d'achat)"
                      >
                        <span className="whitespace-nowrap font-black">Total Ligne</span>
                        <Info size={11} className="text-rose-400 group-hover/tip:text-rose-600 shrink-0 transition-colors" />
                        <div className="absolute bottom-full right-0 mb-2 hidden group-hover/tip:flex flex-col items-end z-50 pointer-events-none w-48 text-right">
                          <div className="bg-slate-900 text-slate-100 text-[11px] font-medium leading-tight py-1.5 px-2.5 rounded-lg shadow-xl border border-slate-700/80">
                            Total débité pour cette ligne (Qté × Coût Unit.)
                          </div>
                          <div className="w-2 h-2 bg-slate-900 rotate-45 -mt-1 border-r border-b border-slate-700/80 mr-2" />
                        </div>
                      </div>
                    </div>

                    {/* Colonne 6: Action */}
                    <div className="text-center">
                      <span className="sr-only">Action</span>
                    </div>
                  </div>

                  {/* LISTE DENSE DES LIGNES DU LOT */}
                  <div className="space-y-2 max-h-[230px] sm:max-h-[270px] overflow-y-auto pr-1">
                    {batchItems.map((row, idx) => {
                      const selItem = catalog.find(i => i.id === row.item_id);
                      const cost = parseFloat(row.unit_cost) || 0;
                      const qty = parseFloat(row.quantity) || 0;
                      const lineTotal = cost * qty;
                      const unitMeasure = selItem ? getItemUnitMeasure(selItem) : 'Unités';
                      const unitAbbr = unitMeasure === 'Kilogramme' ? 'kg' : unitMeasure === 'Mètre' ? 'm' : unitMeasure === 'Litre' ? 'L' : unitMeasure;
                      const isLowStock = selItem && (selItem.stock_quantity || 0) <= (selItem.low_stock_threshold || 5);

                      return (
                        <div key={idx} className="p-2 sm:p-2.5 bg-slate-50/90 hover:bg-white rounded-2xl border border-slate-200/80 flex flex-col md:grid md:grid-cols-[minmax(220px,2fr)_100px_115px_115px_135px_36px] md:items-center gap-2 transition-all hover:border-slate-300 shadow-2xs">
                          {/* Colonne 1 : Article SelectPill & infos enrichies */}
                          <div className="min-w-0">
                            <div className="flex items-center justify-between mb-1 md:hidden">
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Article #{idx + 1}</span>
                              {selItem && (
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                  isLowStock ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                                }`}>
                                  Stock: {selItem.stock_quantity || 0} {unitMeasure}
                                </span>
                              )}
                            </div>
                            <SelectPill
                              options={[
                                { value: '', label: 'Sélectionner un article...' },
                                ...catalog.map(cat => ({
                                  value: cat.id,
                                  label: cat.label,
                                  badge: `Stock: ${cat.stock_quantity || 0}`,
                                  badgeColor: (cat.stock_quantity || 0) <= (cat.low_stock_threshold || 5) ? 'bg-rose-100 text-rose-800 border-rose-300' : 'bg-slate-100 text-slate-700 border-slate-200',
                                  icon: cat.category === 'Uniforme' ? Sparkles : cat.category === 'Manuel' ? BookOpen : cat.category === 'Fourniture' ? Package : cat.category === 'Papeterie' ? FileText : cat.category === 'Service' ? CheckCircle : Tag
                                }))
                              ]}
                              value={row.item_id}
                              onChange={(newId) => {
                                const lastInfo = getLastPurchaseInfo(newId);
                                const item = catalog.find(i => i.id === newId);
                                const newRows = [...batchItems];
                                newRows[idx].item_id = newId;
                                newRows[idx].unit_cost = lastInfo?.unitCost ? lastInfo.unitCost.toString() : (item?.unit_price ? Math.round(item.unit_price * 0.6).toString() : '');
                                setBatchItems(newRows);
                              }}
                              placeholder="Sélectionner un article..."
                              variant="field"
                              size="sm"
                              colorScheme="indigo"
                              className="w-full"
                              searchable={catalog.length > 5}
                            />
                            {selItem && (
                              <div className="hidden md:flex items-center gap-1.5 mt-1 text-[10px] text-slate-500 font-medium truncate">
                                <span className="text-slate-400">Réf : {selItem.category}</span>
                                <span>•</span>
                                <span className="text-slate-600 font-bold">{unitMeasure}</span>
                                <span>•</span>
                                <span 
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded font-medium ${
                                    isLowStock 
                                      ? 'bg-amber-100/90 text-amber-900 border border-amber-300/80 font-bold' 
                                      : 'text-slate-400'
                                  }`}
                                  title={`Seuil d'alerte configuré pour cet article : ${selItem.low_stock_threshold || 5} ${unitMeasure}`}
                                >
                                  Seuil : ≤ {selItem.low_stock_threshold || 5}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* AFFICHAGE DES 2 VALEURS SUR MOBILE (STOCK & COMMANDE) */}
                          <div className="grid grid-cols-2 gap-2 p-2 bg-slate-100/70 rounded-xl border border-slate-200/80 md:hidden text-center">
                            {/* Mobile 1: Qté en Stock */}
                            <div className="flex flex-col items-center justify-center">
                              <span className="text-[9px] font-black uppercase text-slate-500 flex items-center gap-0.5 mb-1" title="Stock physique actuellement en magasin">
                                Stock Actuel
                                <Info size={9} className="text-slate-400" />
                              </span>
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-black ${
                                !selItem 
                                  ? 'bg-slate-200 text-slate-400' 
                                  : isLowStock 
                                    ? 'bg-rose-100 text-rose-800' 
                                    : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                {selItem ? `${selItem.stock_quantity ?? 0} ${unitAbbr}` : '—'}
                              </span>
                              {selItem && (
                                <span className={`text-[9px] mt-0.5 font-medium ${isLowStock ? 'text-amber-700 font-bold' : 'text-slate-400'}`}>
                                  Seuil: ≤{selItem.low_stock_threshold || 5}
                                </span>
                              )}
                            </div>

                            {/* Mobile 2: Qté à Commander */}
                            <div className="flex flex-col items-center justify-center">
                              <span className="text-[9px] font-black uppercase text-indigo-700 flex items-center gap-1 mb-1" title="Quantité à commander au fournisseur">
                                <span>À Commander</span>
                                {selItem && (
                                  <span className="px-1 py-0.2 bg-indigo-100 text-indigo-800 rounded font-bold text-[8px]">
                                    {unitAbbr}
                                  </span>
                                )}
                                <Info size={9} className="text-indigo-500" />
                              </span>
                              <div className="relative w-full flex items-center">
                                <input
                                  required
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  placeholder="Qté"
                                  className={`w-full pl-2 pr-12 py-1 bg-white border ${parseFloat(row.quantity) < 0 ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : 'border-indigo-200 focus:border-indigo-500 text-slate-900'} rounded-md text-xs font-mono font-bold text-center outline-none`}
                                  value={row.quantity}
                                  onChange={(e) => {
                                    const newRows = [...batchItems];
                                    newRows[idx].quantity = e.target.value;
                                    setBatchItems(newRows);
                                  }}
                                />
                                <span className="absolute right-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 px-1 py-0.5 rounded border border-indigo-100 pointer-events-none max-w-[45px] truncate">
                                  {unitAbbr}
                                </span>
                              </div>
                              {parseFloat(row.quantity) < 0 && (
                                <span className="text-[8px] font-bold text-rose-600 mt-0.5">Qté &lt; 0 interdite</span>
                              )}
                            </div>
                          </div>

                          {/* Colonne 2 (Desktop) : Qté en Stock avec largeur confortable */}
                          <div className="hidden md:flex flex-col items-center justify-center">
                            <div 
                              className={`px-2 py-1.5 rounded-xl text-xs font-mono font-black text-center shadow-2xs border transition-all cursor-help group/stock relative w-full flex items-center justify-center gap-1 ${
                                !selItem 
                                  ? 'bg-slate-100 text-slate-400 border-slate-200' 
                                  : isLowStock 
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' 
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              }`}
                              title={selItem ? `Stock actuel en magasin : ${selItem.stock_quantity ?? 0} ${unitMeasure} (Seuil d'alerte: ≤ ${selItem.low_stock_threshold || 5})` : "Sélectionnez un article"}
                            >
                              <span>{selItem ? (selItem.stock_quantity ?? 0) : '—'}</span>
                              {selItem && (
                                <span className="text-[9px] font-sans font-bold px-1 py-0.2 bg-white/90 border border-slate-200/80 rounded text-slate-700 max-w-[45px] truncate inline-block align-middle" title={unitMeasure}>
                                  {unitAbbr}
                                </span>
                              )}

                              {/* Tooltip au survol */}
                              {selItem && (
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover/stock:flex flex-col items-center z-40 pointer-events-none whitespace-nowrap">
                                  <span className="bg-slate-900 text-white text-[10px] font-medium py-1 px-2 rounded-md shadow-lg">
                                    Stock disponible : {selItem.stock_quantity ?? 0} {unitMeasure} • Seuil : ≤{selItem.low_stock_threshold || 5}
                                  </span>
                                  <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mt-0.5" />
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Colonne 3 (Desktop) : Qté à Commander avec saisie ergonomique */}
                          <div className="hidden md:flex flex-col items-center justify-center">
                            <div className="relative flex items-center w-full group/order">
                              <input
                                required
                                type="number"
                                min="0.01"
                                step="any"
                                placeholder="Qté"
                                className={`w-full pl-2 pr-14 py-1.5 bg-white border ${parseFloat(row.quantity) < 0 ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : 'border-slate-200 focus:border-indigo-500 hover:border-indigo-300 text-slate-900'} rounded-xl text-xs font-mono font-bold outline-none shadow-2xs text-center transition-colors`}
                                value={row.quantity}
                                title={`Volume en ${unitMeasure} à commander auprès du fournisseur`}
                                onChange={(e) => {
                                  const newRows = [...batchItems];
                                  newRows[idx].quantity = e.target.value;
                                  setBatchItems(newRows);
                                }}
                              />
                              <span className="absolute right-1.5 px-1.5 py-0.5 bg-indigo-50 border border-indigo-100 rounded text-[9px] font-black text-indigo-700 font-sans pointer-events-none max-w-[50px] truncate" title={unitMeasure}>
                                {unitAbbr}
                              </span>

                              {/* Tooltip au survol */}
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover/order:flex flex-col items-center z-40 pointer-events-none whitespace-nowrap">
                                <span className="bg-slate-900 text-white text-[10px] font-medium py-1 px-2 rounded-md shadow-lg">
                                  Volume à commander ({unitMeasure})
                                </span>
                                <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mt-0.5" />
                              </div>
                            </div>
                            {parseFloat(row.quantity) < 0 && (
                              <span className="text-[8px] font-bold text-rose-600 mt-0.5">Négatif interdit</span>
                            )}
                          </div>

                          {/* Colonne 4 (Desktop) : Coût unitaire achat HTG */}
                          <div className="flex-1 md:flex-none">
                            <div className="flex items-center justify-between mb-1 md:hidden">
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Prix Achat Unit.</span>
                              <span className="text-[9px] text-indigo-600 font-bold">HTG</span>
                            </div>
                            <div className="relative flex items-center group/cost">
                              <input
                                required
                                type="number"
                                step="0.01"
                                placeholder="0.00"
                                className={`w-full pl-2.5 pr-7 py-1.5 bg-white border ${parseFloat(row.unit_cost) < 0 ? 'border-rose-500 ring-2 ring-rose-500/20 text-rose-900' : 'border-slate-200 focus:border-indigo-500 hover:border-indigo-300 text-slate-900'} rounded-xl text-xs font-mono font-bold outline-none shadow-2xs text-right transition-colors`}
                                value={row.unit_cost}
                                title="Prix d'achat unitaire négocié en HTG"
                                onChange={(e) => {
                                  const newRows = [...batchItems];
                                  newRows[idx].unit_cost = e.target.value;
                                  setBatchItems(newRows);
                                }}
                              />
                              <span className="absolute right-2 text-[9px] font-bold text-indigo-600 font-mono pointer-events-none">
                                G
                              </span>

                              {/* Tooltip au survol */}
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover/cost:flex flex-col items-center z-40 pointer-events-none whitespace-nowrap">
                                <span className="bg-slate-900 text-white text-[10px] font-medium py-1 px-2 rounded-md shadow-lg">
                                  Coût unitaire négocié HTG
                                </span>
                                <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mt-0.5" />
                              </div>
                            </div>
                            {parseFloat(row.unit_cost) < 0 && (
                              <span className="text-[8px] font-bold text-rose-600 mt-0.5 text-right block">Négatif interdit</span>
                            )}
                          </div>

                          {/* Colonne 5 (Desktop) : Sous-total ligne HTG avec affichage spacieux */}
                          <div className="flex items-center justify-between md:justify-end gap-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 md:hidden">Total Ligne</span>
                            <div className="text-right group/subtotal relative">
                              <div className="px-2.5 py-1.5 bg-rose-50 border border-rose-200/80 rounded-xl font-mono font-black text-xs text-rose-700 whitespace-nowrap shadow-2xs cursor-help">
                                -{lineTotal.toLocaleString()} <span className="text-[9px] font-sans font-bold text-rose-900">G</span>
                              </div>
                              <div className="hidden md:block text-[9px] text-slate-400 font-medium mt-0.5">
                                {qty} × {cost.toLocaleString()} G
                              </div>

                              {/* Tooltip au survol */}
                              <div className="absolute bottom-full right-0 mb-1.5 hidden group-hover/subtotal:flex flex-col items-end z-40 pointer-events-none whitespace-nowrap">
                                <span className="bg-slate-900 text-white text-[10px] font-medium py-1 px-2 rounded-md shadow-lg">
                                  Total décaissé : {lineTotal.toLocaleString()} Gourdes
                                </span>
                                <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mt-0.5 mr-2" />
                              </div>
                            </div>
                          </div>

                          {/* Colonne 6 (Desktop) : Action suppression */}
                          <div className="flex items-center justify-end md:justify-center">
                            {batchItems.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => setBatchItems(batchItems.filter((_, i) => i !== idx))}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Supprimer cette ligne"
                              >
                                <Trash2 size={16} />
                              </button>
                            ) : (
                              <div className="w-[28px]" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* PIED DE PAGE DU TABLEAU DU BON DE COMMANDE FOURNISSEUR GROUPÉ (CALCUL & AFFICHAGE EN TEMPS RÉEL) */}
                  <div className="bg-slate-900 text-white rounded-2xl p-2.5 sm:px-3 sm:py-2.5 border border-slate-800 shadow-md">
                    {/* Grille Desktop / Tablette : alignée colonne par colonne sur la nouvelle grille sans seuil */}
                    <div className="hidden md:grid md:grid-cols-[minmax(220px,2fr)_100px_115px_115px_135px_36px] gap-2 items-center">
                      {/* Colonne 1 : Libellé Totaux */}
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] font-black uppercase tracking-wider text-slate-100 truncate">
                            Total du Bon de Commande
                          </span>
                          <span className="text-[9px] text-slate-400 font-medium truncate">
                            {batchItems.filter(r => r.item_id).length} réf. active(s) sur {batchItems.length} ligne(s)
                          </span>
                        </div>
                      </div>

                      {/* Colonne 2 : Stock physique actuel total en réserve */}
                      <div className="text-center">
                        <div 
                          className="text-[11px] font-mono font-bold text-slate-300 cursor-help group/totstock relative inline-flex items-center justify-center gap-0.5"
                          title={`Stock cumulé des articles sélectionnés : ${batchTotalCurrentStock.toLocaleString()} unités`}
                        >
                          <span>{batchTotalCurrentStock.toLocaleString()}</span>
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover/totstock:flex flex-col items-center z-50 pointer-events-none whitespace-nowrap">
                            <span className="bg-slate-950 text-slate-200 text-[10px] font-medium py-1 px-2 rounded-md shadow-xl border border-slate-800">
                              Stock physique cumulé en magasin : {batchTotalCurrentStock.toLocaleString()}
                            </span>
                            <div className="w-1.5 h-1.5 bg-slate-950 rotate-45 -mt-0.5 border-r border-b border-slate-800" />
                          </div>
                        </div>
                      </div>

                      {/* Colonne 3 : TOTAL DES QUANTITÉS À COMMANDER (EN TEMPS RÉEL) */}
                      <div className="flex flex-col items-center justify-center">
                        <div 
                          className="w-full px-2 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-mono font-black shadow-sm text-center flex items-center justify-center gap-1 cursor-help group/totqty relative border border-indigo-400/40 transition-colors"
                          title={`Total général des quantités à commander : ${batchTotalOrderQuantity.toLocaleString()} unités`}
                        >
                          <span>{batchTotalOrderQuantity.toLocaleString()}</span>
                          <span className="text-[9px] font-sans font-bold text-indigo-200 uppercase">U</span>

                          {/* Info-bulle explicative au survol */}
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/totqty:flex flex-col items-center z-50 pointer-events-none whitespace-nowrap">
                            <div className="bg-slate-950 text-white text-[10px] font-medium py-1.5 px-2.5 rounded-lg shadow-2xl border border-slate-700 leading-tight text-center">
                              <span className="text-indigo-400 font-black tracking-wider uppercase text-[9px] block">Total Quantités à Commander</span>
                              <div className="text-slate-100 font-mono font-bold text-xs mt-0.5">{batchTotalOrderQuantity.toLocaleString()} unité(s) au fournisseur</div>
                            </div>
                            <div className="w-2 h-2 bg-slate-950 rotate-45 -mt-1 border-r border-b border-slate-700" />
                          </div>
                        </div>
                      </div>

                      {/* Colonne 4 : Coût unitaire moyen (neutre) */}
                      <div className="text-center text-slate-500 text-xs font-mono font-bold">
                        —
                      </div>

                      {/* Colonne 5 : Total général du décaissement */}
                      <div className="text-right pr-2">
                        <div 
                          className="px-2.5 py-1.5 bg-rose-950/80 border border-rose-800/80 rounded-xl text-rose-300 font-mono font-black text-xs whitespace-nowrap inline-block cursor-help group/totcost relative"
                          title={`Montant total décaissé : ${batchTotalDisbursement.toLocaleString()} HTG`}
                        >
                          -{batchTotalDisbursement.toLocaleString()} <span className="text-[9px] font-sans font-bold text-rose-400">G</span>

                          {/* Info-bulle explicative */}
                          <div className="absolute bottom-full right-0 mb-2 hidden group-hover/totcost:flex flex-col items-end z-50 pointer-events-none whitespace-nowrap">
                            <div className="bg-slate-950 text-white text-[10px] font-medium py-1.5 px-2.5 rounded-lg shadow-2xl border border-slate-700 text-right">
                              <span className="text-rose-400 font-black tracking-wider uppercase text-[9px] block">Décaissement Global HTG</span>
                              <div className="text-slate-100 font-mono font-bold text-xs mt-0.5">-{batchTotalDisbursement.toLocaleString()} HTG</div>
                            </div>
                            <div className="w-2 h-2 bg-slate-950 rotate-45 -mt-1 border-r border-b border-slate-700 mr-2" />
                          </div>
                        </div>
                      </div>

                      {/* Colonne 6 : Espace action */}
                      <div className="w-[28px]" />
                    </div>

                    {/* Affichage Mobile Responsive du pied de tableau */}
                    <div className="md:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-200">
                            Pied de Page • Totaux
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {batchItems.filter(r => r.item_id).length} réf. sélectionnée(s)
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 bg-slate-950/60 p-2 rounded-xl border border-slate-800/80">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-indigo-300">Total à Commander :</span>
                          <span className="px-2 py-0.5 bg-indigo-600 text-white rounded-md font-mono text-xs font-black">
                            {batchTotalOrderQuantity.toLocaleString()} unités
                          </span>
                        </div>
                        <div className="font-mono font-black text-xs text-rose-400">
                          -{batchTotalDisbursement.toLocaleString()} G
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* RÉCAPITULATIF BUDGÉTAIRE GROUPÉ */}
                  <div className="bg-gradient-to-br from-rose-50/90 via-slate-50 to-indigo-50/40 p-3 sm:p-3.5 rounded-2xl border border-rose-200/80 shadow-2xs flex items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-rose-950">
                          Total Décaissement Fournisseur
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-600 font-medium flex-wrap">
                        <span>{batchItems.filter(r => r.item_id).length} référence(s)</span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1 bg-indigo-100/90 text-indigo-950 px-2 py-0.5 rounded-md font-bold border border-indigo-200/60">
                          <span className="text-indigo-800">Total Quantités à Commander :</span>
                          <strong className="font-mono text-indigo-950">{batchTotalOrderQuantity.toLocaleString()}</strong> unité(s)
                        </span>
                      </div>
                    </div>
                    
                    <div className="text-right shrink-0">
                      <div className="text-lg sm:text-xl font-black font-mono text-rose-700 tracking-tight flex items-baseline gap-1">
                        <span>-{batchTotalDisbursement.toLocaleString()}</span>
                        <span className="text-xs font-bold font-sans text-rose-900">HTG</span>
                      </div>
                    </div>
                  </div>

                </div>

                {/* PIED DU FORMULAIRE EN LOT AVEC VALIDATION EN TEMPS RÉEL */}
                {(() => {
                  const hasNegativeQty = batchItems.some(r => r.item_id && parseFloat(r.quantity) < 0);
                  const hasNegativeCost = batchItems.some(r => r.item_id && parseFloat(r.unit_cost) < 0);
                  const hasValidRows = batchItems.some(r => r.item_id && parseFloat(r.quantity) > 0);
                  const isBatchBlocked = isSubmitting || !batchSupplier.trim() || !hasValidRows || hasNegativeQty || hasNegativeCost;

                  return (
                    <div className="pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="text-[10px] text-slate-400 hidden sm:flex items-center gap-1">
                          <ShieldCheck size={13} className="text-emerald-600" />
                          <span>Réapprovisionnement multi-lignes certifié dans le registre scolaire</span>
                        </div>

                        {hasNegativeQty && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                            <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                            <span>Quantité négative détectée dans le lot</span>
                          </span>
                        )}
                        {hasNegativeCost && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-in fade-in">
                            <AlertOctagon size={12} className="shrink-0 text-rose-600" />
                            <span>Prix unitaire négatif dans le lot</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                        <button 
                          type="button"
                          onClick={() => setShowPurchaseModal(false)} 
                          className="w-full sm:w-auto px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all border border-slate-200 cursor-pointer text-center"
                        >
                          Annuler
                        </button>
                        
                        <button 
                          disabled={isBatchBlocked} 
                          type="submit" 
                          className="w-full sm:w-auto px-5 py-2 bg-slate-900 hover:bg-slate-800 active:scale-98 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-sm shadow-slate-900/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                          <span>Valider la Commande Groupée</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL D'AJUSTEMENT PHYSIQUE DE STOCK & COMPTAGE */}
      <InventoryAdjustmentModal
        isOpen={!!adjustingStockItem}
        onClose={() => setAdjustingStockItem(null)}
        item={adjustingStockItem}
        onSaveAdjustment={handleSaveInventoryAdjustment}
        isSubmitting={isSubmitting}
      />

      {/* MODAL FICHE D'INVENTAIRE A4 IMPRIMABLE & EXCEL */}
      <PrintableInventoryModal
        isOpen={showInventorySheetModal}
        onClose={() => setShowInventorySheetModal(false)}
        catalog={catalog}
        schoolDetails={schoolDetails}
        academicYearLabel={academicYears.find(y => y.id === selectedYearId)?.label || 'Année Académique'}
        selectedCategory={inventoryCategoryFilter}
      />

      {/* MODAL MODIFICATION / VÉRIFICATION RAPIDE DE L'UNITÉ DE MESURE */}
      {quickUnitItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-4 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-500/20 rounded-xl border border-indigo-400/30">
                  <Package size={18} className="text-indigo-200" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-white">Unité de Mesure de l'Article</h4>
                  <p className="text-[11px] text-indigo-200 truncate max-w-[260px]">{quickUnitItem.label}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickUnitItem(null)}
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-xl text-xs text-indigo-900 leading-relaxed">
                <p className="font-medium">
                  Tous les articles ne sont pas conditionnés à la pièce. Définissez l'unité contextuelle adéquate afin d'assurer une gestion et des bons de commande fidèles à la réalité.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                  <span>Sélectionner l'Unité de Mesure</span>
                  <span className="text-[10px] text-indigo-600 font-bold">Actuel : {getItemUnitMeasure(quickUnitItem)}</span>
                </label>
                <SelectPill
                  options={[
                    ...STANDARD_SUPPLY_UNITS.map(u => ({
                      value: u.value,
                      label: u.label,
                      badge: u.categoryHint
                    })),
                    { value: 'Autre', label: 'Autre (Saisie personnalisée...)', badge: 'Personnalisé' }
                  ]}
                  value={STANDARD_SUPPLY_UNITS.some(u => u.value === quickUnitValue) ? quickUnitValue : 'Autre'}
                  onChange={(val) => {
                    if (val !== 'Autre') {
                      setQuickUnitValue(val);
                    } else {
                      setQuickUnitValue('');
                    }
                  }}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  searchable={true}
                  placeholder="Sélectionner l'unité..."
                  className="w-full"
                />

                {(!STANDARD_SUPPLY_UNITS.some(u => u.value === quickUnitValue)) && (
                  <input
                    autoFocus
                    type="text"
                    placeholder="Préciser l'unité exacte (ex: Sac, Livre, Bidon, Rouleau...)"
                    className="mt-2 w-full px-3.5 py-2 bg-white text-slate-900 border border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 rounded-xl text-xs font-bold outline-none transition-all shadow-2xs"
                    value={quickUnitValue}
                    onChange={e => setQuickUnitValue(e.target.value)}
                  />
                )}
              </div>

              {/* Raccourcis fréquents */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Suggestions rapides :</span>
                <div className="flex flex-wrap gap-1.5">
                  {['Pièce', 'Kilogramme', 'Litre', 'Pack', 'Boîte', 'Paire', 'Carton', 'Aune'].map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setQuickUnitValue(unit)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all border cursor-pointer ${
                        quickUnitValue === unit
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickUnitItem(null)}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all border border-slate-200 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!quickUnitValue.trim()}
                onClick={() => handleQuickSaveUnit(quickUnitItem, quickUnitValue)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm shadow-indigo-600/20 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                <span>Mettre à jour l'unité</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SuppliesView;