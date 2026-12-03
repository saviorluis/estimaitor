'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { FormData, EstimateData } from '@/lib/types';
import { calculateEstimate } from '@/lib/estimator';
import { useCompanySettings } from '@/contexts/CompanySettingsContext';
import { US_STATES } from '@/lib/salesTax';
import {
  ESTIMATE_HANDOFF_STORAGE_KEY,
  draftFormResetFromHandoff,
  isEstimatorFormDestination,
  missingWindowQuoteInputs,
  missingWindowQuoteInputsFromForm,
  takeDraftEstimateHandoffIf,
  type DraftEstimateHandoff,
} from '@/lib/prospects/estimateHandoff';
import { CLEANING_OPPORTUNITY_LABELS, COUNT_CONFIDENCE_LABELS } from '@/lib/prospects/types';
import { getWindowCounts, normalizeWindowCounts } from '@/lib/proposals';
import {
  getRecommendedCleaners,
  CLEANING_TYPE_DESCRIPTIONS,
  calculateHourlyTravelFee,
  getEffectiveTravelMiles,
  TRAVEL_FEES,
  splitPrincipalAndVctSqFt,
  WINDOW_CLEANING_MINIMUM_CHARGE
} from '@/lib/constants';

interface EstimatorFormProps {
  onEstimateCalculated: (data: EstimateData, formValues: FormData) => void;
  /** Called after a prospect handoff is applied, so a stale estimate is not shown as this draft. */
  onProspectDraftApplied?: (missingInputs: string[]) => void;
}

// Storage key for saving form data
const STORAGE_KEY = 'estimaitor_form_data';

const ESTIMATOR_DEFAULTS: FormData = {
  projectType: 'office',
  cleaningType: 'final',
  squareFootage: 5000,
  hasVCT: false,
  vctSquareFootage: 0,
  distanceFromOffice: 20,
  gasPrice: 3.50,
  applyMarkup: true,
  stayingOvernight: false,
  numberOfNights: 1,
  numberOfCleaners: 3,
  urgencyLevel: 1,
  needsPressureWashing: false,
  pressureWashingServices: [],
  pressureWashingArea: 0,
  pressureWashingType: 'soft_wash',
  needsWindowCleaning: false,
  numberOfWindows: 0,
  numberOfLargeWindows: 0,
  numberOfHighAccessWindows: 0,
  windowCondition: 'standard',
  numberOfDisplayCases: 0,
  truckStopIncludesFastFood: false,
  truckStopFastFoodSquareFootage: 0,
  needsPainting: false,
  paintingSquareFootage: 0,
  paintingType: 'interior',
  paintingRooms: 0,
  paintingCoats: 1,
  paintingCeilingHeight: 0,
};

export default function EstimatorForm({ onEstimateCalculated, onProspectDraftApplied }: EstimatorFormProps) {
  const { salesTaxRate } = useCompanySettings();
  const [isLoaded, setIsLoaded] = useState(false);
  const [prospectDraft, setProspectDraft] = useState<DraftEstimateHandoff | null>(null);
  const draftHandoff = useRef<DraftEstimateHandoff | null>(null);
  const formInitialized = useRef(false);

  // Get saved form data from localStorage (memoized) - excludes client-specific info
  const getSavedFormData = useCallback((): Partial<FormData> => {
    if (typeof window === 'undefined') return {};
    
    try {
      const savedData = localStorage.getItem(STORAGE_KEY);
      if (savedData) {
        const parsedData = JSON.parse(savedData);
        // Exclude client-specific information from loaded data
        const { clientName, projectName, projectStreet, projectCity, projectState, projectZip, isProspectDraft, prospectId, quoteNotes, clientPhone, clientEmail, ...technicalData } = parsedData;
        return technicalData;
      }
      return {};
    } catch (error) {
      console.error('Error loading saved form data:', error);
      return {};
    }
  }, []);

  // Memoized default values. A pending Make Quote handoff must not pick up the last job.
  const defaultValues = useMemo(() => {
    const pendingHandoff =
      typeof window !== 'undefined' && Boolean(window.localStorage.getItem(ESTIMATE_HANDOFF_STORAGE_KEY));
    return {
      ...ESTIMATOR_DEFAULTS,
      ...(pendingHandoff ? {} : getSavedFormData()),
    };
  }, [getSavedFormData]);

  // Initialize form
  const { register, handleSubmit, watch, setValue, reset, getValues, formState: { errors } } = useForm<FormData>({
    defaultValues
  });



  // Watch form values
  const formValues = watch();
  const watchedDistance = watch('distanceFromOffice');
  const {
    squareFootage,
    stayingOvernight,
    urgencyLevel,
    needsPressureWashing,
    needsWindowCleaning
  } = formValues;
  const isWindowOnly = formValues.cleaningType === 'window_cleaning_only';
  const requiredForWindowJob = (message: string) => (value: unknown, data: FormData) =>
    data.cleaningType !== 'window_cleaning_only' || Boolean(value) || message;

  // Hydrate once. A later effect run must not reset from localStorage over a new prospect draft.
  useEffect(() => {
    if (formInitialized.current) {
      if (draftHandoff.current) setProspectDraft(draftHandoff.current);
      return;
    }
    formInitialized.current = true;

    const draft = takeDraftEstimateHandoffIf(window.localStorage, (h) => isEstimatorFormDestination(h.destination));
    draftHandoff.current = draft;
    if (draft) {
      const nextValues = {
        ...ESTIMATOR_DEFAULTS,
        ...draftFormResetFromHandoff(draft, getSavedFormData()),
      } as FormData;
      reset(nextValues);
      setProspectDraft(draft);
      const missing = missingWindowQuoteInputs(draft);
      onProspectDraftApplied?.(missing);
      // Auto-calculate only for complete window drafts; final/VCT need contractor-chosen subtype inputs.
      if (draft.destination === 'window_cleaning' && missing.length === 0) {
        const formData = normalizeWindowCounts(nextValues);
        queueMicrotask(() => {
          onEstimateCalculated(calculateEstimate(formData, salesTaxRate), formData);
        });
      }
    } else {
      const savedData = getSavedFormData();
      if (Object.keys(savedData).length > 0) {
        reset({ ...ESTIMATOR_DEFAULTS, ...savedData });
      }
    }
    setIsLoaded(true);
  }, [getSavedFormData, onEstimateCalculated, onProspectDraftApplied, reset, salesTaxRate]);

  // Combined effect for form updates and localStorage saving
  useEffect(() => {
    if (!isLoaded) return;
    
    // Update recommended cleaners when square footage changes
    if (squareFootage) {
      const newRecommendedCleaners = getRecommendedCleaners(squareFootage);
      setValue('numberOfCleaners', newRecommendedCleaners);
    }
    
    // Save form data to localStorage (excluding client-specific information)
    try {
      const { clientName, projectName, projectStreet, projectCity, projectState, projectZip, isProspectDraft, prospectId, quoteNotes, clientPhone, clientEmail, ...technicalData } = formValues;
      const formDataToSave = {
        ...technicalData,
        gasPrice: typeof formValues.gasPrice === 'string' 
          ? parseFloat(formValues.gasPrice) 
          : formValues.gasPrice
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(formDataToSave));
    } catch (error) {
      console.error('Error saving form data:', error);
    }
  }, [formValues, isLoaded, squareFootage, setValue]);

  // Optimized form submission handler
  const onSubmit: SubmitHandler<FormData> = useCallback((data) => {
    const formData = normalizeWindowCounts({
      ...data,
      isProspectDraft: Boolean(data.isProspectDraft || draftHandoff.current),
      prospectId: data.prospectId || draftHandoff.current?.prospectId,
      gasPrice: typeof data.gasPrice === 'string' ? parseFloat(data.gasPrice) : data.gasPrice
    });
    if (formData.cleaningType === 'window_cleaning_only' && missingWindowQuoteInputsFromForm(data).length > 0) {
      return;
    }

    const estimate = calculateEstimate(formData, salesTaxRate);
    onEstimateCalculated(estimate, formData);
  }, [onEstimateCalculated, salesTaxRate]);

  // Memoized urgency description function
  const getUrgencyDescription = useCallback((level: number): string => {
    if (level <= 2) return 'Low (No Rush)';
    if (level <= 5) return 'Medium';
    if (level <= 8) return 'High';
    return 'Urgent (ASAP)';
  }, []);

  // Memoized recommended cleaners
  const recommendedCleaners = useMemo(() => 
    getRecommendedCleaners(squareFootage || 0), 
    [squareFootage]
  );

  // Show loading state
  if (!isLoaded) {
    return (
      <div className="p-6 bg-white dark:bg-slate-800 rounded-lg shadow">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-3/4"></div>
          <div className="space-y-3">
            <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded"></div>
            <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded"></div>
            <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded"></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 bg-white dark:bg-slate-800 rounded-lg shadow">
      <h2 className="text-2xl font-bold mb-6 text-gray-800 dark:text-gray-200">
        Estimate Calculator
      </h2>

      {prospectDraft && (
        <section
          aria-labelledby="prospect-draft-heading"
          className="mb-6 rounded-lg border border-sky-300 bg-sky-50 p-4 text-sm text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100"
          data-testid="prospect-draft-banner"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 id="prospect-draft-heading" className="font-semibold">
              Draft proposal from prospect: {prospectDraft.prospectLabel}
            </h3>
            <button
              type="button"
              onClick={() => setProspectDraft(null)}
              className="shrink-0 rounded-md border border-sky-300 px-2 py-1 text-xs font-medium hover:bg-sky-100 dark:border-sky-700 dark:hover:bg-sky-900"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1">
            This is an editable {CLEANING_OPPORTUNITY_LABELS[prospectDraft.destination]} draft, not a signed,
            approved, or final contract. Known prospect details are filled in. Missing estimate fields are left
            blank — nothing is invented.
            {prospectDraft.destination === 'final_cleaning'
              ? ' Choose the final-clean combination (rough / final / …) on this form.'
              : ''}
          </p>
          {prospectDraft.windowCountReference && !prospectDraft.windowCounts && prospectDraft.destination === 'window_cleaning' && (
            <p className="mt-2" data-testid="window-count-reference">
              <span className="font-medium">Research window total (not applied as a split):</span>{' '}
              {prospectDraft.windowCountReference.count.toLocaleString('en-US')} ·{' '}
              {COUNT_CONFIDENCE_LABELS[prospectDraft.windowCountReference.confidence] || 'Unverified'}
            </p>
          )}
          {(prospectDraft.sourceLabel || prospectDraft.sourceNote || prospectDraft.sourceUrl) && (
            <p className="mt-2">
              <span className="font-medium">Source:</span>{' '}
              {[prospectDraft.sourceLabel, prospectDraft.sourceNote, prospectDraft.sourceUrl].filter(Boolean).join(' · ')}
            </p>
          )}
          {prospectDraft.accessNotes && (
            <p className="mt-2 whitespace-pre-line">
              <span className="font-medium">Access:</span> {prospectDraft.accessNotes}
            </p>
          )}
          {prospectDraft.notes && (
            <p className="mt-2 whitespace-pre-line">
              <span className="font-medium">Prospect notes:</span> {prospectDraft.notes}
            </p>
          )}
          {prospectDraft.destination === 'window_cleaning' && missingWindowQuoteInputsFromForm(formValues).length > 0 && (
            <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" role="alert" data-testid="draft-missing-inputs">
              <p className="font-medium">Add these to calculate the draft:</p>
              <ul className="mt-1 list-disc pl-5">
                {missingWindowQuoteInputsFromForm(formValues).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">


        {/* Project Type (window-only jobs are described by customer type instead) */}
        <div hidden={isWindowOnly}>
          <label htmlFor="projectType" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
            Project Type
          </label>
          <select
            id="projectType"
            {...register('projectType', { required: 'Project type is required' })}
            className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
          >
            <option value="restaurant">Restaurant</option>
            <option value="fast_food">Fast Food</option>
            <option value="medical">Medical Facility</option>
            <option value="assisted_living">🏘️ Assisted Living Facility</option>
            <option value="retail">Retail Store</option>
            <option value="office">Office Building</option>
            <option value="industrial">Industrial/Warehouse</option>
            <option value="educational">Educational Facility</option>
            <option value="hotel">Hotel</option>
            <option value="jewelry_store">Jewelry Store</option>
            <option value="grocery_store">Organic Grocery Store</option>
            <option value="hardware_store">Hardware Store</option>
            <option value="yoga_studio">Yoga Studio</option>
            <option value="kids_fitness">Kids Fitness</option>
            <option value="bakery">Bakery</option>
            <option value="interactive_toy_store">Interactive Toy Store</option>
            <option value="church">Church</option>
            <option value="arcade">Arcade</option>
            <option value="coffee_shop">Coffee Shop</option>
            <option value="truck_stop">Truck Stop</option>
            <option value="luxury_garage">Luxury Garage</option>
            <option value="fire_station">Fire Station</option>
            <option value="home_renovation">Home Renovation</option>
            <option value="building_shell">Building Shell</option>
            <option value="other">Other</option>
          </select>
          {errors.projectType && (
            <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.projectType.message}</p>
          )}
        </div>

        {formValues.projectType === 'luxury_garage' && !isWindowOnly && (
          <p className="text-sm text-gray-600 dark:text-gray-400 -mt-2">
            Count loft plus both bays in square footage. A typical independent suite is about 2,250 sq ft
            (high bay, standard bay, loft). Scope includes garage doors, windows, interior glass, and sweep/mop.
          </p>
        )}

        {formValues.projectType === 'truck_stop' && !isWindowOnly && (
          <div className="space-y-3 rounded-md border border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-800/50 p-4">
            <div className="flex items-start gap-3">
              <input
                id="truckStopIncludesFastFood"
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                {...register('truckStopIncludesFastFood', {
                  onChange: (e) => {
                    if (!e.target.checked) {
                      setValue('truckStopFastFoodSquareFootage', 0);
                    }
                  }
                })}
              />
              <label htmlFor="truckStopIncludesFastFood" className="text-sm text-gray-700 dark:text-gray-300">
                <span className="font-medium">Includes fast food restaurant</span>
                <span className="block text-gray-600 dark:text-gray-400 mt-0.5">
                  Enter the QSR area separately from the main truck stop square footage; it is priced and listed on the quote.
                </span>
              </label>
            </div>
            {formValues.truckStopIncludesFastFood && (
              <div>
                <label
                  htmlFor="truckStopFastFoodSquareFootage"
                  className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300"
                >
                  Fast food / QSR area (sq ft)
                </label>
                <input
                  id="truckStopFastFoodSquareFootage"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  {...register('truckStopFastFoodSquareFootage', {
                    valueAsNumber: true,
                    min: { value: 1, message: 'Enter at least 1 sq ft for the fast food area' },
                    validate: (v, data) => {
                      if (!data.truckStopIncludesFastFood) return true;
                      const n = typeof v === 'number' ? v : parseFloat(String(v));
                      if (n == null || Number.isNaN(n) || n < 1) {
                        return 'Fast food area square footage is required when QSR is included';
                      }
                      return true;
                    }
                  })}
                  className="w-full max-w-xs p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                  placeholder="e.g. 1200"
                />
                {errors.truckStopFastFoodSquareFootage && (
                  <p className="mt-1 text-sm text-red-600 dark:text-red-400">
                    {errors.truckStopFastFoodSquareFootage.message}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Cleaning Type */}
        <div>
          <label htmlFor="cleaningType" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
            Cleaning Type
          </label>
          <select
            id="cleaningType"
            {...register('cleaningType', { required: 'Cleaning type is required' })}
            className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
          >
            <option value="rough">Rough Clean (80% rate)</option>
            <option value="final">Final Clean (120% rate)</option>
            <option value="rough_final">Rough & Final Clean (140% rate)</option>
            <option value="rough_final_touchup">Rough, Final & Touchup (160% rate)</option>
            <option value="vct_only">VCT Stripping/Waxing Only</option>
            <option value="window_cleaning_only">Window Cleaning</option>
          </select>
          {formValues.cleaningType && (
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              {CLEANING_TYPE_DESCRIPTIONS[formValues.cleaningType]}
            </p>
          )}
          {errors.cleaningType && (
            <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.cleaningType.message}</p>
          )}
        </div>

        {/* Building Square Footage or Bed/Baths - Only for traditional cleaning types */}
        {!['pressure_washing', 'vct_only', 'window_cleaning_only'].includes(formValues.cleaningType) && (
          <>
            {formValues.projectType === 'assisted_living' ? (
              <div>
                <label htmlFor="numberOfBedBaths" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  🏘️ Number of Bed/Bath Units
                </label>
                <input
                  id="numberOfBedBaths"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="500"
                  {...register('numberOfBedBaths', { 
                    required: 'Number of bed/bath units is required',
                    min: { value: 1, message: 'Must be at least 1 unit' },
                    max: { value: 500, message: 'Maximum 500 units' }
                  })}
                  className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 text-lg"
                  placeholder="Enter number of bed/bath units"
                />
                <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                  Each unit includes one bedroom and one bathroom. Pricing includes base facility fee for cafeteria, laundry, utility rooms, and common areas.
                </p>
                {errors.numberOfBedBaths && (
                  <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.numberOfBedBaths.message}</p>
                )}
              </div>
            ) : (
              <div>
                <label htmlFor="squareFootage" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  🏢 Building Size - Total Square Footage
                </label>
                <input
                  id="squareFootage"
                  type="number"
                  inputMode="numeric"
                  min="100"
                  max="1000000"
                  {...register('squareFootage', { 
                    required: !['pressure_washing', 'vct_only', 'window_cleaning_only'].includes(formValues.cleaningType) ? 'Building square footage is required' : false,
                    min: { value: 100, message: 'Minimum 100 sq ft' },
                    max: { value: 1000000, message: 'Maximum 1,000,000 sq ft' }
                  })}
                  className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 text-lg"
                  placeholder="Enter total building square footage for interior cleaning"
                />
                <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                  This is the total interior space to be cleaned (offices, hallways, bathrooms, etc.)
                </p>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                  Recommended cleaners: {recommendedCleaners}
                </p>
                {errors.squareFootage && (
                  <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.squareFootage.message}</p>
                )}
              </div>
            )}
          </>
        )}

        {/* VCT Flooring - Show for traditional cleaning types as option, or required for VCT only */}
        {(formValues.cleaningType === 'vct_only' || !['pressure_washing', 'vct_only', 'window_cleaning_only'].includes(formValues.cleaningType)) && (
          <div className="space-y-3">
            {formValues.cleaningType === 'vct_only' ? (
              <>
                <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100">🏢 VCT Stripping & Waxing Details</h3>
                <div>
                  <label htmlFor="vctSquareFootage" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    VCT Square Footage to Strip & Wax
                  </label>
                  <input
                    id="vctSquareFootage"
                    type="number"
                    inputMode="numeric"
                    min="100"
                    max="1000000"
                    {...register('vctSquareFootage', { 
                      required: formValues.cleaningType === 'vct_only' ? 'VCT square footage is required' : false,
                      min: { value: 100, message: 'Minimum 100 sq ft' },
                      max: { value: 1000000, message: 'Maximum 1,000,000 sq ft' }
                    })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 text-lg"
                    placeholder="Enter total VCT square footage"
                  />
                  <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                    Total area of VCT flooring that needs stripping, waxing, and buffing
                  </p>
                  {errors.vctSquareFootage && (
                    <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.vctSquareFootage.message}</p>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center space-x-3">
                  <input
                    id="hasVCT"
                    type="checkbox"
                    {...register('hasVCT')}
                    className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600 rounded"
                  />
                  <label htmlFor="hasVCT" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    Has VCT Flooring (Dynamic pricing: $1.50-$2.20/sq ft)
                  </label>
                </div>
                
                {watch('hasVCT') && (
                  <div>
                    <label htmlFor="vctSquareFootage" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                      VCT Square Footage (included in building size)
                    </label>
                    <input
                      id="vctSquareFootage"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="1000000"
                      {...register('vctSquareFootage', { 
                        required: watch('hasVCT') ? 'VCT square footage is required when VCT is selected' : false,
                        min: { value: 0, message: 'VCT square footage cannot be negative' },
                        max: { value: 1000000, message: 'Maximum 1,000,000 sq ft' },
                        validate: (value) => {
                          const building = Number(formValues.squareFootage) || 0;
                          const vct = Number(value) || 0;
                          if (building > 0 && vct > building) {
                            return 'VCT sq ft cannot be more than the building square footage';
                          }
                          return true;
                        }
                      })}
                      className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 text-lg"
                      placeholder="Enter VCT square footage"
                    />
                    {(() => {
                      const split = splitPrincipalAndVctSqFt(
                        Number(formValues.squareFootage) || 0,
                        true,
                        Number(formValues.vctSquareFootage) || 0
                      );
                      return (
                        <p className="mt-2 text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-slate-800 rounded-md p-3">
                          Building {split.total.toLocaleString()} sq ft splits into{' '}
                          <span className="font-medium">{split.principal.toLocaleString()} sq ft principal cleaning</span>
                          {' + '}
                          <span className="font-medium">{split.vct.toLocaleString()} sq ft VCT strip/wax</span>.
                          VCT is not billed on top of the full building.
                        </p>
                      );
                    })()}
                    {errors.vctSquareFootage && (
                      <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.vctSquareFootage.message}</p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Distance and Gas Price */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="distanceFromOffice" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
              Distance from Office (miles)
            </label>
            <input
              id="distanceFromOffice"
              type="number"
              min="0"
              max="500"
              {...register('distanceFromOffice', { 
                required: 'Distance is required',
                min: { value: 0, message: 'Distance cannot be negative' },
                max: { value: 500, message: 'Maximum 500 miles' }
              })}
              data-needs-input={
                prospectDraft &&
                (formValues.distanceFromOffice === undefined || Number.isNaN(Number(formValues.distanceFromOffice)))
                  ? true
                  : undefined
              }
              className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              placeholder="Distance in miles"
            />
            {errors.distanceFromOffice && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.distanceFromOffice.message}</p>
            )}
            {/* Travel Time and Cost Display */}
            {watchedDistance > 0 && (
              <div className="mt-2 p-2 bg-blue-50 dark:bg-blue-900/20 rounded border border-blue-200 dark:border-blue-700">
                <p className="text-xs text-blue-700 dark:text-blue-300">
                  One-way drive (~{TRAVEL_FEES.AVERAGE_SPEED_MPH} mph): ~
                  {Math.round((watchedDistance / TRAVEL_FEES.AVERAGE_SPEED_MPH) * 10) / 10} h · Travel fee:{' '}
                  {calculateHourlyTravelFee(watchedDistance).toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD'
                  })}
                </p>
                {watchedDistance > TRAVEL_FEES.LOCAL_ONE_WAY_MAX_MILES && (
                  <p className="text-xs text-blue-600/90 dark:text-blue-400/90 mt-1">
                    {watchedDistance >= TRAVEL_FEES.FULL_ROUND_TRIP_AT_ONE_WAY_MILES ? (
                      <>
                        At {TRAVEL_FEES.FULL_ROUND_TRIP_AT_ONE_WAY_MILES}+ mi one-way, billable drive distance is full
                        round-trip ({getEffectiveTravelMiles(watchedDistance).toLocaleString()} mi).
                      </>
                    ) : (
                      <>
                        Between {TRAVEL_FEES.LOCAL_ONE_WAY_MAX_MILES} and{' '}
                        {TRAVEL_FEES.FULL_ROUND_TRIP_AT_ONE_WAY_MILES} mi one-way, return travel is phased in (not a full
                        double until {TRAVEL_FEES.FULL_ROUND_TRIP_AT_ONE_WAY_MILES} mi). Billable miles for the fee:{' '}
                        {getEffectiveTravelMiles(watchedDistance).toLocaleString()} mi.
                      </>
                    )}
                  </p>
                )}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="gasPrice" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
              Gas Price per Gallon ($)
            </label>
            <input
              id="gasPrice"
              type="number"
              step="0.01"
              min="1"
              max="10"
              {...register('gasPrice', {
                validate: (value) => {
                  const raw = value as unknown;
                  if (raw === '' || raw === undefined || raw === null) return true;
                  const price = typeof raw === 'number' ? raw : parseFloat(String(raw));
                  if (!Number.isFinite(price) || price < 1) return 'Minimum $1.00';
                  if (price > 10) return 'Maximum $10.00';
                  return true;
                },
              })}
              className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              placeholder="3.50"
            />
            {errors.gasPrice && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.gasPrice.message}</p>
            )}
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">The travel fee does not use this price.</p>
          </div>
        </div>

        {/* Team and Urgency */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="numberOfCleaners" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
              Number of Cleaners
            </label>
            <input
              id="numberOfCleaners"
              type="number"
              min="1"
              max="50"
              {...register('numberOfCleaners', { 
                required: 'Number of cleaners is required',
                min: { value: 1, message: 'Minimum 1 cleaner' },
                max: { value: 50, message: 'Maximum 50 cleaners' }
              })}
              className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
            />
            {errors.numberOfCleaners && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.numberOfCleaners.message}</p>
            )}
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Changes the price only when the crew stays overnight. A day job keeps the same price.
            </p>
          </div>
          <div>
            <label htmlFor="urgencyLevel" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
              Urgency Level: {urgencyLevel} - {getUrgencyDescription(urgencyLevel)}
            </label>
            <input
              id="urgencyLevel"
              type="range"
              min="1"
              max="10"
              {...register('urgencyLevel')}
              className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
            />
            <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mt-1">
              <span>No Rush</span>
              <span>Medium</span>
              <span>Urgent</span>
            </div>
          </div>
        </div>

        {/* Staying Overnight */}
        <div className="border-t pt-4">
          <div className="flex items-center space-x-3 mb-4">
            <input
              id="stayingOvernight"
              type="checkbox"
              {...register('stayingOvernight')}
              className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600 rounded"
            />
            <label htmlFor="stayingOvernight" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Team will be staying overnight
            </label>
          </div>
          
          {stayingOvernight && (
            <div>
              <label htmlFor="numberOfNights" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                Number of Nights
              </label>
              <input
                id="numberOfNights"
                type="number"
                min="1"
                max="30"
                {...register('numberOfNights', { 
                  min: { value: 1, message: 'Minimum 1 night' },
                  max: { value: 30, message: 'Maximum 30 nights' }
                })}
                className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              />
              {errors.numberOfNights && (
                <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.numberOfNights.message}</p>
              )}
            </div>
          )}
        </div>

        {/* Pricing Options */}
        <div className="border-t pt-4">
          <div className="flex items-center space-x-3">
            <input
              id="applyMarkup"
              type="checkbox"
              {...register('applyMarkup')}
              className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600 rounded"
            />
            <label htmlFor="applyMarkup" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Apply 20% Professional Markup
            </label>
            <span className="text-xs text-gray-500 dark:text-gray-400">(Overhead, insurance, profit)</span>
          </div>
        </div>

        {/* Window Cleaning - Show as option for traditional cleaning, required for window cleaning only */}
        {(formValues.cleaningType === 'window_cleaning_only' || !['pressure_washing', 'vct_only', 'window_cleaning_only'].includes(formValues.cleaningType)) && (
        <div className="border-t pt-4">
          {formValues.cleaningType === 'window_cleaning_only' ? (
            <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">🪟 Window Cleaning Service Details</h3>
          ) : (
            <div className="flex items-center space-x-3 mb-4">
              <input
                id="needsWindowCleaning"
                type="checkbox"
                {...register('needsWindowCleaning')}
                className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600 rounded"
                defaultChecked={formValues.projectType === 'assisted_living'}
              />
              <label htmlFor="needsWindowCleaning" className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Needs Window Cleaning
              </label>
            </div>
          )}
          
          {isWindowOnly && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <fieldset
                data-needs-input={!formValues.windowCustomerType || undefined}
                aria-describedby={errors.windowCustomerType ? 'windowCustomerType-error' : undefined}
              >
                <legend className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Customer Type</legend>
                <div className="space-y-2">
                  {([
                    ['residential', 'Residential'],
                    ['commercial', 'Commercial / Storefront'],
                  ] as const).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="radio"
                        value={value}
                        {...register('windowCustomerType', {
                          validate: requiredForWindowJob('Select the customer type'),
                        })}
                        className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {errors.windowCustomerType && (
                  <p id="windowCustomerType-error" className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
                    {errors.windowCustomerType.message}
                  </p>
                )}
              </fieldset>
              <fieldset
                data-needs-input={!formValues.windowServiceSides || undefined}
                aria-describedby={errors.windowServiceSides ? 'windowServiceSides-error' : undefined}
              >
                <legend className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Service Sides</legend>
                <div className="space-y-2">
                  {([
                    ['exterior', 'Exterior Only'],
                    ['interior', 'Interior Only'],
                    ['interior_exterior', 'Interior + Exterior'],
                  ] as const).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="radio"
                        value={value}
                        {...register('windowServiceSides', {
                          validate: requiredForWindowJob('Select which sides of the glass are cleaned'),
                        })}
                        className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Interior + Exterior is the regular rate. Interior only or exterior only is half that rate. This choice is printed on the proposal.
                </p>
                {errors.windowServiceSides && (
                  <p id="windowServiceSides-error" className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
                    {errors.windowServiceSides.message}
                  </p>
                )}
              </fieldset>
              <fieldset>
                <legend className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Window Condition</legend>
                <div className="space-y-2">
                  {([
                    ['standard', 'Standard Condition'],
                    ['poor', 'Poor Condition'],
                  ] as const).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="radio"
                        value={value}
                        {...register('windowCondition')}
                        className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 dark:border-gray-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Estimating only. The customer proposal shows the finished price and does not list this selection.
                </p>
              </fieldset>
            </div>
          )}

          {(needsWindowCleaning || formValues.cleaningType === 'window_cleaning_only' || formValues.projectType === 'assisted_living') && (
            <div className="space-y-4">
              {isWindowOnly && (
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Each window type with a count above zero is listed as its own line on the quote and invoice. Window
                  cleaning has a{' '}
                  {WINDOW_CLEANING_MINIMUM_CHARGE.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} minimum
                  (before markup); a smaller job gets a separate minimum service charge line for the difference.
                </p>
              )}
              
              <div
                className="grid grid-cols-1 md:grid-cols-3 gap-4"
                data-needs-input={
                  prospectDraft &&
                  !formValues.numberOfWindows &&
                  !formValues.numberOfLargeWindows &&
                  !formValues.numberOfHighAccessWindows
                    ? true
                    : undefined
                }
              >
                <div>
                  <label htmlFor="numberOfWindows" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    Standard Windows
                  </label>
                  <input
                    id="numberOfWindows"
                    type="number"
                    min="0"
                    {...register('numberOfWindows', { 
                      min: { value: 0, message: 'Cannot be negative' },
                      validate: (_value, data) =>
                        data.cleaningType !== 'window_cleaning_only' ||
                        getWindowCounts(data).total > 0 ||
                        'Enter the standard, large, and high-access counts. A research total is not used as a split.',
                    })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label htmlFor="numberOfLargeWindows" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    Large Windows
                  </label>
                  <input
                    id="numberOfLargeWindows"
                    type="number"
                    min="0"
                    {...register('numberOfLargeWindows', { 
                      min: { value: 0, message: 'Cannot be negative' }
                    })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label htmlFor="numberOfHighAccessWindows" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    High Access Windows
                  </label>
                  <input
                    id="numberOfHighAccessWindows"
                    type="number"
                    min="0"
                    {...register('numberOfHighAccessWindows', { 
                      min: { value: 0, message: 'Cannot be negative' }
                    })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="0"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Display Cases (Jewelry Store) */}
        {formValues.projectType === 'jewelry_store' && (
          <div className="border-t pt-4">
            <label htmlFor="numberOfDisplayCases" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
              Number of Display Cases
            </label>
            <input
              id="numberOfDisplayCases"
              type="number"
              min="0"
              max="1000"
              {...register('numberOfDisplayCases', { 
                min: { value: 0, message: 'Cannot be negative' },
                max: { value: 1000, message: 'Maximum 1,000 cases' }
              })}
              className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              placeholder="Enter number of display cases"
            />
            {errors.numberOfDisplayCases && (
              <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.numberOfDisplayCases.message}</p>
            )}
          </div>
        )}

        {/* Client Information for Professional Quote Generation */}
        <div className="border-t pt-6 mt-8">
          <div className="bg-gradient-to-r from-green-50 to-blue-50 dark:from-green-900/20 dark:to-blue-900/20 p-6 rounded-lg border border-green-200 dark:border-green-700 mb-4">
            <h3 className="text-lg font-semibold mb-2 text-gray-800 dark:text-gray-200 flex items-center">
              📋 Professional Quote Information
            </h3>
            <div className="flex justify-between items-center mb-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Add client details to generate a professional quote document (optional for basic estimates)
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setValue('clientName', '');
                    setValue('projectName', '');
                    setValue('projectStreet', '');
                    setValue('projectCity', '');
                    setValue('projectState', '');
                    setValue('projectZip', '');
                  }}
                  className="text-xs px-3 py-1 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300 rounded transition-colors"
                >
                  Clear Fields
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // Clear any old saved data that might contain client info
                    localStorage.removeItem(STORAGE_KEY);
                    // Clear the current form client fields
                    setValue('clientName', '');
                    setValue('projectName', '');
                    setValue('projectStreet', '');
                    setValue('projectCity', '');
                    setValue('projectState', '');
                    setValue('projectZip', '');
                    alert('Cleared all saved client data!');
                  }}
                  className="text-xs px-3 py-1 bg-red-100 hover:bg-red-200 dark:bg-red-900/30 dark:hover:bg-red-900/50 text-red-700 dark:text-red-400 rounded transition-colors"
                >
                  Reset Saved Data
                </button>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="clientName" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  Client Name
                </label>
                <input
                  id="clientName"
                  type="text"
                  {...register('clientName')}
                  className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                  placeholder="Enter client name for quote"
                />
              </div>
              <div>
                <label htmlFor="projectName" className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  Project Name
                </label>
                <input
                  id="projectName"
                  type="text"
                  {...register('projectName')}
                  className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                  placeholder="Enter project name for quote"
                />
              </div>
            </div>

            <fieldset className="mt-4">
              <legend className="block text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">Project Address</legend>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
                <div className="md:col-span-6">
                  <label htmlFor="projectStreet" className="block text-xs font-medium mb-1 text-gray-600 dark:text-gray-300">
                    Street
                  </label>
                  <input
                    id="projectStreet"
                    type="text"
                    autoComplete="street-address"
                    {...register('projectStreet', { maxLength: { value: 120, message: 'Street is too long' } })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="123 Main St"
                    aria-invalid={errors.projectStreet ? 'true' : 'false'}
                    aria-describedby={errors.projectStreet ? 'projectStreet-error' : undefined}
                  />
                </div>
                <div className="md:col-span-3">
                  <label htmlFor="projectCity" className="block text-xs font-medium mb-1 text-gray-600 dark:text-gray-300">
                    City
                  </label>
                  <input
                    id="projectCity"
                    type="text"
                    autoComplete="address-level2"
                    {...register('projectCity', { maxLength: { value: 60, message: 'City is too long' } })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="High Point"
                    aria-invalid={errors.projectCity ? 'true' : 'false'}
                    aria-describedby={errors.projectCity ? 'projectCity-error' : undefined}
                  />
                </div>
                <div className="md:col-span-1">
                  <label htmlFor="projectState" className="block text-xs font-medium mb-1 text-gray-600 dark:text-gray-300">
                    State
                  </label>
                  <select
                    id="projectState"
                    autoComplete="address-level1"
                    {...register('projectState')}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                  >
                    <option value="">—</option>
                    {US_STATES.map(({ code, name }) => (
                      <option key={code} value={code}>
                        {code} – {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="projectZip" className="block text-xs font-medium mb-1 text-gray-600 dark:text-gray-300">
                    ZIP
                  </label>
                  <input
                    id="projectZip"
                    type="text"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    {...register('projectZip', {
                      pattern: { value: /^\s*\d{5}(-\d{4})?\s*$/, message: 'Use a 5-digit ZIP (or ZIP+4)' },
                    })}
                    className="w-full p-3 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                    placeholder="27265"
                    aria-invalid={errors.projectZip ? 'true' : 'false'}
                    aria-describedby={errors.projectZip ? 'projectZip-error' : undefined}
                  />
                </div>
              </div>
              {errors.projectStreet && (
                <p id="projectStreet-error" className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
                  {errors.projectStreet.message}
                </p>
              )}
              {errors.projectCity && (
                <p id="projectCity-error" className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
                  {errors.projectCity.message}
                </p>
              )}
              {errors.projectZip && (
                <p id="projectZip-error" className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
                  {errors.projectZip.message}
                </p>
              )}
            </fieldset>
          </div>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className="w-full brand-fill text-white py-3 px-6 rounded-md hover:opacity-95 focus:ring-2 focus:ring-offset-2 transition-colors duration-200 font-medium text-lg"
        >
          Calculate Estimate
        </button>
      </form>
    </div>
  );
} 