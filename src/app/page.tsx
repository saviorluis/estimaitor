'use client';

import { useState, useEffect, useCallback } from 'react';
import { Settings } from 'lucide-react';
import EstimatorForm from '@/components/EstimatorForm';
import PressureWashingCalculator from '@/components/PressureWashingCalculator';
import JanitorialContractForm from '@/components/JanitorialContractForm';
import EstimateResult from '@/components/EstimateResult';
import AdminThemeMenu from '@/components/AdminThemeMenu';
import SettingsPanel from '@/components/SettingsPanel';
import ContractPDF from '@/components/ContractPDF';
import { EstimateData, FormData } from '@/lib/types';
import { calculateEstimate } from '@/lib/estimator';
import { getSalesTaxRate } from '@/lib/salesTax';
import { getEstimateDisplayTotals } from '@/lib/utils';
import { isPressureWashingJob } from '@/lib/pressureWashDocs';
import {
  buildProposal,
  getWindowCounts,
  normalizeWindowCounts,
  resolveServiceType,
} from '@/lib/proposals';
import { pdf } from '@react-pdf/renderer';
import { useCompanySettings } from '@/contexts/CompanySettingsContext';
import {
  darkenHex,
  DEFAULT_BRAND_COLOR,
  formatCompanyCityLine,
  isCompanyIdentityComplete,
  isValidBrandColor,
} from '@/lib/companySettings';
import { RESTORE_NOTICE_KEY } from '@/lib/backup';
import { DOCUMENT_ATTRIBUTION } from '@/lib/attribution';

// Storage keys for saved data
const ESTIMATE_STORAGE_KEY = 'estimaitor_estimate_data';
const FORM_STORAGE_KEY = 'estimaitor_saved_form_data';
const PAST_ENTRIES_KEY = 'estimaitor_past_entries';
const APP_MODE_KEY = 'estimaitor_app_mode';

// Type for past entries
interface PastEntry {
  id: string;
  date: string;
  clientName: string;
  projectName: string;
  projectType: string;
  squareFootage: number;
  totalPrice: number;
  estimateData: EstimateData;
  formData: FormData;
}

/** The job-site address stays with the open quote only; history keeps the rest of the form. */
function toHistoryFormData(formValues: FormData): FormData {
  const { projectStreet, projectCity, projectState, projectZip, ...historyFormData } = formValues;
  void projectStreet;
  void projectCity;
  void projectState;
  void projectZip;
  return historyFormData;
}

const formatMoney = (amount: number) =>
  `$${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function formatEntryTotal(entry: PastEntry): string {
  if (!entry.formData || !entry.estimateData) return formatMoney(entry.totalPrice);
  const proposal = buildProposal(entry.formData, entry.estimateData);
  if (proposal) return formatMoney(proposal.amounts.total);
  return formatMoney(getEstimateDisplayTotals(entry.formData, entry.estimateData).total);
}

// Types for contract data (imported from JanitorialContractForm)
interface ContractData {
  monthlyRate: number;
  annualRate: number;
  pricePerSqFt?: number;
  pricePerRoom?: number;
  serviceScope: any;
  schedule: any;
  contractTerms: any;
}

interface JanitorialFormData {
  facilityName: string;
  facilityAddress: string;
  city: string;
  state: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  buildingType: any;
  measurementType: 'square_footage' | 'room_count';
  squareFootage?: number;
  roomCount?: number;
  bathroomCount: number;
  floorType: 'carpet' | 'hard_floor' | 'mixed';
  serviceFrequency: 'daily' | 'weekly' | 'bi_weekly' | 'monthly';
  serviceDays: string[];
  serviceTime: 'morning' | 'afternoon' | 'evening' | 'overnight';
  contractLength: 6 | 12 | 24 | 36;
  startDate: string;
  specialRequirements?: string;
}

// App modes: cleaning + pressure washing + optional janitorial contract
export type AppMode = 'cleaning' | 'pressure_washing' | 'contract';

const VISIBLE_MODES: AppMode[] = ['cleaning', 'pressure_washing', 'contract'];

interface ModeConfig {
  title: string;
  subtitle: string;
  description: string;
  color: string;
  features: string[];
}

const MODE_CONFIGS: Record<AppMode, ModeConfig> = {
  cleaning: {
    title: 'Final Cleaning',
    subtitle: 'Interior / Exterior Cleaning Estimate',
    description: 'Commercial cleaning calculator: project type, square footage, cleaning type, travel, and quote options.',
    color: 'from-indigo-600 to-indigo-800',
    features: ['Project type', 'Square footage', 'Cleaning type', 'Travel & fees', 'Quote generation']
  },
  pressure_washing: {
    title: 'Pressure Washing',
    subtitle: 'Pressure Washing Estimate',
    description: 'Standalone pressure washing calculator: area, service type, multiple surfaces, travel, and markup.',
    color: 'from-sky-600 to-sky-800',
    features: ['Area & service type', 'Multiple surfaces', 'Travel', 'Markup', 'Quote generation']
  },
  contract: {
    title: 'Janitorial Contract',
    subtitle: 'Recurring Service Contract Creation',
    description: 'Specialized tool for ongoing janitorial contracts with recurring pricing and schedules.',
    color: 'from-purple-600 to-purple-800',
    features: ['Contract templates', 'Recurring schedules', 'Service agreements', 'Annual pricing']
  }
};

import Image from 'next/image';

export default function Home() {
  const { settings, documentCompanyInfo } = useCompanySettings();
  const [estimateData, setEstimateData] = useState<EstimateData | null>(null);
  const [formData, setFormData] = useState<FormData | null>(null);
  const [contractData, setContractData] = useState<ContractData | null>(null);
  const [janitorialFormData, setJanitorialFormData] = useState<JanitorialFormData | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [pastEntries, setPastEntries] = useState<PastEntry[]>([]);
  const [showPastEntries, setShowPastEntries] = useState(false);
  const [currentMode, setCurrentMode] = useState<AppMode>('cleaning');
  const [showAdminThemeMenu, setShowAdminThemeMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  // Load saved data on initial render
  useEffect(() => {
    // Only run in browser environment
    if (typeof window === 'undefined') return;

    try {
      const notice = sessionStorage.getItem(RESTORE_NOTICE_KEY);
      if (notice) {
        sessionStorage.removeItem(RESTORE_NOTICE_KEY);
        setRestoreNotice(notice);
      }
      const savedEstimate = localStorage.getItem(ESTIMATE_STORAGE_KEY);
      const savedForm = localStorage.getItem(FORM_STORAGE_KEY);
      const savedEntries = localStorage.getItem(PAST_ENTRIES_KEY);
      const savedMode = localStorage.getItem(APP_MODE_KEY);
      
      if (savedEstimate && savedForm) {
        setEstimateData(JSON.parse(savedEstimate));
        setFormData(normalizeWindowCounts(JSON.parse(savedForm)));
      }
      
      if (savedEntries) {
        setPastEntries(JSON.parse(savedEntries));
      }

      if (savedMode && ['cleaning', 'pressure_washing', 'contract'].includes(savedMode)) {
        setCurrentMode(savedMode as AppMode);
      } else if (savedMode === 'pro' || savedMode === 'simple' || savedMode === 'wizard') {
        setCurrentMode('cleaning');
      } else if (savedMode === 'contract') {
        setCurrentMode('contract');
      }
    } catch (error) {
      console.error('Error loading saved data:', error);
    }
    
    setIsLoaded(true);
  }, []);

  // Save mode when it changes
  useEffect(() => {
    if (isLoaded) {
      localStorage.setItem(APP_MODE_KEY, currentMode);
    }
  }, [currentMode, isLoaded]);

  useEffect(() => {
    if (!isLoaded || !formData) return;
    const next = calculateEstimate(formData, getSalesTaxRate(settings.state));
    setEstimateData(next);
    try {
      localStorage.setItem(ESTIMATE_STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      console.error('Error updating estimate tax:', error);
    }
  }, [isLoaded, settings.state, formData]);

  const handleProspectDraftApplied = useCallback((missingInputs: string[]) => {
    if (missingInputs.length === 0) return;
    setEstimateData(null);
    setFormData(null);
    try {
      localStorage.removeItem(ESTIMATE_STORAGE_KEY);
      localStorage.removeItem(FORM_STORAGE_KEY);
    } catch (error) {
      console.error('Error clearing leftover estimate for prospect draft:', error);
    }
  }, []);

  const handleEstimateCalculated = (data: EstimateData, submitted: FormData) => {
    const formValues = submitted;
    setEstimateData(data);
    setFormData(formValues);

    // Save to past entries only for cleaning (table is cleaning-specific)
    if (currentMode === 'cleaning') {
      const historyFormData = toHistoryFormData(formValues);
      const newEntry: PastEntry = {
        id: Date.now().toString(),
        date: new Date().toLocaleString(),
        clientName: formValues.clientName || 'Unnamed Client',
        projectName: formValues.projectName || 'Unnamed Project',
        projectType: formValues.projectType,
        squareFootage: formValues.squareFootage,
        totalPrice: data.totalPrice,
        estimateData: data,
        formData: historyFormData
      };
      const updatedEntries = [newEntry, ...pastEntries].slice(0, 20);
      setPastEntries(updatedEntries);
      localStorage.setItem(PAST_ENTRIES_KEY, JSON.stringify(updatedEntries));
    }
  };

  const handleContractGenerated = (data: ContractData, formValues: JanitorialFormData) => {
    setContractData(data);
    setJanitorialFormData(formValues);
  };

  // Function to clear saved data
  const handleClearSavedData = () => {
    localStorage.removeItem(ESTIMATE_STORAGE_KEY);
    localStorage.removeItem(FORM_STORAGE_KEY);
    localStorage.removeItem('estimaitor_form_data');
    localStorage.removeItem('estimaitor_simple_form_data');
    localStorage.removeItem('estimaitor_contract_form_data');
    setEstimateData(null);
    setFormData(null);
    setContractData(null);
    setJanitorialFormData(null);
    window.location.reload();
  };
  
  // Function to load a past entry
  const handleLoadPastEntry = (entry: PastEntry) => {
    setEstimateData(entry.estimateData);
    setFormData(normalizeWindowCounts(entry.formData));
    localStorage.setItem(ESTIMATE_STORAGE_KEY, JSON.stringify(entry.estimateData));
    localStorage.setItem(FORM_STORAGE_KEY, JSON.stringify(entry.formData));
    setShowPastEntries(false);
  };
  
  // Function to delete a past entry
  const handleDeletePastEntry = (id: string) => {
    const updatedEntries = pastEntries.filter(entry => entry.id !== id);
    setPastEntries(updatedEntries);
    localStorage.setItem(PAST_ENTRIES_KEY, JSON.stringify(updatedEntries));
  };

  // Function to switch modes
  const handleModeSwitch = (mode: AppMode) => {
    setCurrentMode(mode);
    // Clear current data when switching modes
    setEstimateData(null);
    setFormData(null);
    setContractData(null);
    setJanitorialFormData(null);
  };

  const currentConfig = MODE_CONFIGS[currentMode];
  const contractCompanyInfo = {
    name: documentCompanyInfo.name,
    address: documentCompanyInfo.address,
    city: documentCompanyInfo.city,
    phone: documentCompanyInfo.phone,
    email: documentCompanyInfo.email,
    website: documentCompanyInfo.website,
    logoSrc: documentCompanyInfo.logoSrc,
  };

  // Add a loading state to prevent rendering until data is loaded
  if (!isLoaded) {
    return (
      <main className="flex flex-col min-h-screen">
        <header className="py-8 bg-gradient-to-r from-indigo-600 to-indigo-800 text-white rounded-xl shadow-lg mb-8">
          <div className="container mx-auto px-4 text-center">
            <h1 className="text-4xl md:text-5xl font-bold mb-2">EstimAItor</h1>
            <p className="text-xl text-indigo-100">
              AI Commercial Cleaning Estimator for Construction Projects
            </p>
          </div>
        </header>
        <div className="container mx-auto px-4 flex items-center justify-center py-12">
          <div className="text-center">
            <p className="text-lg text-gray-700 dark:text-gray-300 mb-4">Loading application...</p>
            <div className="animate-pulse w-16 h-16 mx-auto rounded-full bg-indigo-400"></div>
          </div>
        </div>
      </main>
    );
  }

  const brandColor = isValidBrandColor(settings.brandColor) ? settings.brandColor : DEFAULT_BRAND_COLOR;
  const headerStyle = {
    background: `linear-gradient(to right, ${brandColor}, ${darkenHex(brandColor, 0.22)})`,
  };

  return (
    <main className="flex flex-col min-h-screen">
      <header className="relative py-8 text-white rounded-xl shadow-lg mb-8" style={headerStyle}>
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="absolute top-4 left-4 p-2 rounded-lg bg-black/20 hover:bg-black/30 transition-colors"
          aria-label="Open settings"
        >
          <Settings className="w-6 h-6" />
        </button>
        <div className="container mx-auto px-4 text-center">
          <h1 className="text-4xl md:text-5xl font-bold mb-2">{settings.appName || 'EstimAItor'}</h1>
          {settings.name && (
            <p className="text-sm opacity-80 mb-1">{settings.name}{settings.estimatorName ? ` · ${settings.estimatorName}` : ''}</p>
          )}
          <p className="text-xl opacity-90 mb-2">
            {currentConfig.subtitle}
          </p>
          <p className="text-sm opacity-75 max-w-2xl mx-auto">
            {currentConfig.description}
          </p>
          <div className="mt-4 flex justify-center space-x-4">
            {pastEntries.length > 0 && currentMode === 'cleaning' && (
              <button
                onClick={() => setShowPastEntries(!showPastEntries)}
                className="text-sm text-white bg-black bg-opacity-20 hover:bg-opacity-30 px-3 py-1 rounded transition-colors"
              >
                {showPastEntries ? 'Hide Past Entries' : 'Show Past Entries'} ({pastEntries.length})
              </button>
            )}
            {(estimateData || formData || contractData || janitorialFormData) && (
              <button
                onClick={handleClearSavedData}
                className="text-sm text-white bg-black bg-opacity-20 hover:bg-opacity-30 px-3 py-1 rounded transition-colors"
              >
                Clear Current Data
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 mb-12">
        {restoreNotice && (
          <p role="status" className="mb-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
            {restoreNotice}
          </p>
        )}
        {/* Past Entries Section - Only show in Cleaning mode */}
        {showPastEntries && currentMode === 'cleaning' && (
          <div className="mb-8 bg-white dark:bg-gray-800 rounded-lg shadow p-4">
            <h2 className="text-xl font-bold mb-4 text-gray-800 dark:text-white border-b pb-2">Past Estimates</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full bg-white dark:bg-gray-800">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-700">
                    <th className="py-2 px-4 text-left">Date</th>
                    <th className="py-2 px-4 text-left">Client</th>
                    <th className="py-2 px-4 text-left">Project</th>
                    <th className="py-2 px-4 text-left">Type</th>
                    <th className="py-2 px-4 text-right">Size</th>
                    <th className="py-2 px-4 text-right">Total</th>
                    <th className="py-2 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pastEntries.map((entry) => (
                    <tr key={entry.id} className="border-t dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-750">
                      <td className="py-2 px-4">{entry.date}</td>
                      <td className="py-2 px-4">{entry.clientName}</td>
                      <td className="py-2 px-4">{entry.projectName}</td>
                      {entry.formData && resolveServiceType(entry.formData) === 'window_cleaning' ? (
                        <>
                          <td className="py-2 px-4">Window Cleaning</td>
                          <td className="py-2 px-4 text-right">
                            {getWindowCounts(entry.formData).total.toLocaleString()} windows
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2 px-4">{entry.projectType.replace('_', ' ')}</td>
                          <td className="py-2 px-4 text-right">{entry.squareFootage.toLocaleString()} sq ft</td>
                        </>
                      )}
                      <td className="py-2 px-4 text-right">{formatEntryTotal(entry)}</td>
                      <td className="py-2 px-4 flex justify-center space-x-2">
                        <button 
                          onClick={() => handleLoadPastEntry(entry)}
                          className="bg-blue-500 hover:bg-blue-600 text-white px-2 py-1 rounded text-xs"
                        >
                          Load
                        </button>
                        <button 
                          onClick={() => handleDeletePastEntry(entry.id)}
                          className="bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded text-xs"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="card h-full">
            {currentMode === 'contract' ? (
              <JanitorialContractForm onContractGenerated={handleContractGenerated} />
            ) : currentMode === 'pressure_washing' ? (
              <PressureWashingCalculator onEstimateCalculated={handleEstimateCalculated} />
            ) : (
              <EstimatorForm
                onEstimateCalculated={handleEstimateCalculated}
                onProspectDraftApplied={handleProspectDraftApplied}
              />
            )}
          </div>
          
          {(estimateData && formData && (
            (currentMode === 'cleaning' && !isPressureWashingJob(formData)) ||
            (currentMode === 'pressure_washing' && isPressureWashingJob(formData))
          )) || (contractData && janitorialFormData && currentMode === 'contract') ? (
            <div className="card h-full">
              {currentMode === 'contract' && contractData && janitorialFormData ? (
                <div className="p-6 bg-white dark:bg-slate-800 rounded-lg shadow">
                  <h2 className="text-2xl font-bold mb-6 text-gray-800 dark:text-gray-200">
                    Janitorial Contract Summary
                  </h2>
                  
                  {/* Contract Overview */}
                  <div className="bg-purple-50 dark:bg-purple-900/20 p-4 rounded-lg border border-purple-200 dark:border-purple-700 mb-6">
                    <h3 className="text-lg font-semibold mb-4 text-purple-800 dark:text-purple-200">📄 Contract Overview</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Facility</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">{janitorialFormData.facilityName}</p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Contact</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">{janitorialFormData.contactName}</p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Building Type</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">{janitorialFormData.buildingType.replace('_', ' ')}</p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Service Frequency</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">{janitorialFormData.serviceFrequency.replace('_', ' ')}</p>
                      </div>
                    </div>
                  </div>

                  {/* Pricing Summary */}
                  <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg border border-green-200 dark:border-green-700 mb-6">
                    <h3 className="text-lg font-semibold mb-4 text-green-800 dark:text-green-200">💰 Pricing Summary</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="text-center">
                        <p className="text-sm text-gray-600 dark:text-gray-300">Monthly Rate</p>
                        <p className="text-3xl font-bold text-green-600 dark:text-green-400">
                          ${contractData.monthlyRate.toLocaleString()}
                        </p>
                        {contractData.pricePerSqFt && (
                          <p className="text-sm text-gray-500 dark:text-gray-400">${contractData.pricePerSqFt.toFixed(2)}/sq ft/month</p>
                        )}
                        {contractData.pricePerRoom && (
                          <p className="text-sm text-gray-500 dark:text-gray-400">${contractData.pricePerRoom.toFixed(2)}/room/month</p>
                        )}
                      </div>
                      <div className="text-center">
                        <p className="text-sm text-gray-600 dark:text-gray-300">Annual Rate</p>
                        <p className="text-3xl font-bold text-purple-600 dark:text-purple-400">
                          ${contractData.annualRate.toLocaleString()}
                        </p>
                        {contractData.contractTerms.annualDiscount > 0 && (
                          <p className="text-sm text-green-700 dark:text-green-400">
                            {contractData.contractTerms.annualDiscount}% contract discount applied
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Service Schedule */}
                  <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg border border-blue-200 dark:border-blue-700 mb-6">
                    <h3 className="text-lg font-semibold mb-4 text-blue-800 dark:text-blue-200">📅 Service Schedule</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Frequency</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {contractData.schedule.frequency.replace('_', ' ')}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Service Time</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {janitorialFormData.serviceTime}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-gray-300">Estimated Hours</p>
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {contractData.schedule.estimatedHours} hours per {janitorialFormData.serviceFrequency === 'daily' ? 'week' : janitorialFormData.serviceFrequency}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Service Scope Preview */}
                  <div className="bg-orange-50 dark:bg-orange-900/20 p-4 rounded-lg border border-orange-200 dark:border-orange-700 mb-6">
                    <h3 className="text-lg font-semibold mb-4 text-orange-800 dark:text-orange-200">🧹 Service Scope Preview</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <h4 className="font-medium text-gray-800 dark:text-gray-200 mb-2">Daily Tasks</h4>
                        <ul className="text-sm text-gray-600 dark:text-gray-300 space-y-1">
                          {contractData.serviceScope.daily.slice(0, 3).map((task: string, index: number) => (
                            <li key={index}>• {task}</li>
                          ))}
                          {contractData.serviceScope.daily.length > 3 && (
                            <li className="text-gray-500 dark:text-gray-400">+ {contractData.serviceScope.daily.length - 3} more tasks...</li>
                          )}
                        </ul>
                      </div>
                      <div>
                        <h4 className="font-medium text-gray-800 dark:text-gray-200 mb-2">Weekly/Monthly Tasks</h4>
                        <ul className="text-sm text-gray-600 dark:text-gray-300 space-y-1">
                          {contractData.serviceScope.weekly.slice(0, 2).map((task: string, index: number) => (
                            <li key={index}>• {task}</li>
                          ))}
                          {contractData.serviceScope.monthly.slice(0, 1).map((task: string, index: number) => (
                            <li key={index}>• {task}</li>
                          ))}
                          <li className="text-gray-500 dark:text-gray-400">+ Complete scope in full contract...</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Contract Actions */}
                  <div className="flex flex-col sm:flex-row gap-4 mt-6">
                    <button
                      onClick={async () => {
                        try {
                          const contractNumber = `CONTRACT-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
                          
                          const blob = await pdf(
                            <ContractPDF
                              contractData={contractData}
                              formData={janitorialFormData}
                              companyInfo={contractCompanyInfo}
                              contractNumber={contractNumber}
                            />
                          ).toBlob();
                          
                          const url = URL.createObjectURL(blob);
                          const fileName = `${janitorialFormData.facilityName.replace(/[^a-z0-9]/gi, '_')}_Janitorial_Contract.pdf`;
                          
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = fileName;
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          
                          setTimeout(() => URL.revokeObjectURL(url), 100);
                        } catch (error) {
                          console.error('Error generating contract PDF:', error);
                          alert('Error generating contract PDF. Please try again.');
                        }
                      }}
                      className="flex-1 bg-purple-600 text-white py-3 px-6 rounded-lg font-medium hover:bg-purple-700 transition-colors duration-200"
                    >
                      📄 Download Contract PDF
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          if (!isCompanyIdentityComplete(settings)) {
                            alert(
                              'Company setup incomplete — add your business name, address, phone, and email in Settings before emailing a contract.'
                            );
                            return;
                          }

                          const contractNumber = `CONTRACT-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
                          
                          const blob = await pdf(
                            <ContractPDF
                              contractData={contractData}
                              formData={janitorialFormData}
                              companyInfo={contractCompanyInfo}
                              contractNumber={contractNumber}
                            />
                          ).toBlob();
                          
                          // Convert blob to base64 for email attachment
                          const reader = new FileReader();
                          reader.onloadend = async () => {
                            const base64data = reader.result as string;
                            const base64Content = base64data.split(',')[1];
                            
                            // Call email API
                            const response = await fetch('/api/email', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                type: 'contract',
                                data: {
                                  clientName: janitorialFormData.contactName,
                                  clientEmail: janitorialFormData.contactEmail,
                                  facilityName: janitorialFormData.facilityName,
                                  monthlyRate: contractData.monthlyRate,
                                  contractTerm: contractData.contractTerms.length,
                                  companyName: contractCompanyInfo.name,
                                  companyAddress: settings.address.trim(),
                                  companyCityLine: formatCompanyCityLine(settings).trim(),
                                  companyPhone: contractCompanyInfo.phone,
                                  companyEmail: contractCompanyInfo.email,
                                  pdfAttachment: {
                                    filename: `${janitorialFormData.facilityName.replace(/[^a-z0-9]/gi, '_')}_Contract.pdf`,
                                    content: base64Content
                                  }
                                }
                              })
                            });
                            
                            const result = await response.json();
                            if (result.success) {
                              alert('Contract sent successfully!');
                            } else {
                              alert(`Error sending email: ${result.error || 'Unknown error'}`);
                            }
                          };
                          reader.readAsDataURL(blob);
                        } catch (error) {
                          console.error('Error sending contract email:', error);
                          alert('Error sending contract email. Please try again.');
                        }
                      }}
                      className="flex-1 bg-green-700 text-white py-3 px-6 rounded-lg font-medium hover:bg-green-800 transition-colors duration-200"
                    >
                      📧 Email Contract
                    </button>
                  </div>
                </div>
              ) : (
                <EstimateResult estimateData={estimateData!} formData={formData!} />
              )}
            </div>
          ) : (
            <div className="card h-full flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 dark:from-slate-800 dark:to-slate-900">
              <div className="text-center p-8">
                {currentMode === 'contract' ? (
                  <>
                    <h2 className="text-2xl font-semibold mb-4 text-purple-600 dark:text-purple-400">Contract Generator</h2>
                    <p className="text-gray-600 dark:text-gray-300 mb-6">
                      Fill out the facility information and service requirements to generate a comprehensive janitorial service contract.
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="text-2xl font-semibold mb-4 text-indigo-600 dark:text-indigo-400">No Estimate Yet</h2>
                    <p className="text-gray-600 dark:text-gray-300 mb-6">
                      Fill out the form to generate a detailed estimate for your commercial cleaning project.
                    </p>
                  </>
                )}
                <div className="p-4 bg-indigo-50 dark:bg-slate-700 rounded-lg">
                  <p className="text-sm text-indigo-800 dark:text-indigo-200">
                    Your {currentMode === 'contract' ? 'contracts' : 'estimates'} are automatically saved and will be available when you return.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Mode Switching Buttons */}
        <div className="mt-12 bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <h3 className="text-lg font-semibold mb-4 text-gray-800 dark:text-white text-center">
            Switch Calculator Mode
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {VISIBLE_MODES.map((mode) => {
              const config = MODE_CONFIGS[mode];
              const isActive = currentMode === mode;
              
              return (
                <button
                  key={mode}
                  onClick={() => handleModeSwitch(mode)}
                  className={`p-4 rounded-lg border-2 transition-all duration-200 text-left ${
                    isActive
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20'
                      : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <h4 className={`font-semibold ${
                      isActive ? 'text-indigo-700 dark:text-indigo-300' : 'text-gray-800 dark:text-white'
                    }`}>
                      {config.title}
                    </h4>
                    {isActive && (
                      <span className="text-indigo-600 dark:text-indigo-400">
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
                    {config.description}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {config.features.slice(0, 3).map((feature, index) => (
                      <span
                        key={index}
                        className={`text-xs px-2 py-1 rounded ${
                          isActive
                            ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-800 dark:text-indigo-200'
                            : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {feature}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <footer className="mt-12 text-center text-sm text-gray-500 dark:text-gray-400 py-6 border-t border-gray-200 dark:border-gray-700">
          <p>© {new Date().getFullYear()} {settings.appName || 'EstimAItor'}{settings.name ? ` · ${settings.name}` : ''}</p>
          <p className="mt-1">
            Prices based on East Coast rates
            {settings.homeBase ? ` • Home Base: ${settings.homeBase}` : ''}
          </p>
          <p className="mt-1">Current Mode: <span className="font-semibold">{currentConfig.title}</span></p>
          <p className="mt-2">{DOCUMENT_ATTRIBUTION}</p>
        </footer>
        {/* Admin Access Logo */}
        <div className="fixed bottom-4 right-4 cursor-pointer hover:opacity-80 transition-opacity">
          <Image
            src="/favicon.ico"
            alt="Calculator Logo"
            width={96}
            height={96}
            className="rounded-full shadow-lg"
            priority
            onClick={() => {
              const passcode = prompt('Enter admin passcode:');
              if (passcode === '1234') {
                setShowAdminThemeMenu(true);
              } else if (passcode !== null) {
                alert('Incorrect passcode');
              }
            }}
          />
        </div>
      </div>

      <AdminThemeMenu 
        isOpen={showAdminThemeMenu} 
        onClose={() => setShowAdminThemeMenu(false)} 
      />
      <SettingsPanel isOpen={showSettings} onClose={() => setShowSettings(false)} />
    </main>
  );
} 