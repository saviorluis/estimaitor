import { FormData, EstimateData, CleaningType, ProjectType, PricingMethod, WindowCondition, WindowServiceSides } from './types';
import { 
  BASE_RATE_PER_SQFT, 
  BUILDING_SHELL_RATE_PER_SQFT,
  PROJECT_TYPE_MULTIPLIERS, 
  CLEANING_TYPE_MULTIPLIERS,
  CLEANING_TYPE_TIME_MULTIPLIERS,
  getTravelRate,
  calculateHourlyTravelFee,
  getDriveTimeHours,
  MOBILIZATION_FEES,
  calculateMobilizationFee,
  HOTEL_COST_PER_NIGHT,
  PER_DIEM_PER_DAY,
  PRESSURE_WASHING,
  PRESSURE_WASHING_RATES,
  WINDOW_CLEANING,
  WINDOW_CLEANING_MINIMUM_CHARGE,
  DISPLAY_CASE,
  PAINTING_RATES,
  ASSISTED_LIVING_PRICING,
  MARKUP_PERCENTAGE,
  URGENCY_MULTIPLIERS,
  SCHEDULING_FEE,
  INVOICING_FEE,
  calculateRoomBasedPrice,
  calculateRoomBasedHours
} from './constants';
import { SALES_TAX_RATE } from './salesTax';
import { getVCTCostPerSqFt, splitPrincipalAndVctSqFt, VCT_SQFT_PER_HOUR } from './vct';

// ===================== CALCULATION CACHE =====================

// Cache for expensive calculations
const calculationCache = new Map<string, number>();

// Cache key generator for calculations
function generateCacheKey(prefix: string, ...params: (string | number | boolean)[]): string {
  return `${prefix}:${params.join(':')}`;
}

// ===================== OPTIMIZED CALCULATION FUNCTIONS =====================

function calculateBasePrice(
  squareFootage: number,
  projectType: ProjectType,
  cleaningType: CleaningType
): number {
  const cacheKey = generateCacheKey('basePrice', squareFootage, projectType, cleaningType);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  const projectMultiplier = PROJECT_TYPE_MULTIPLIERS[projectType];
  const cleaningMultiplier = CLEANING_TYPE_MULTIPLIERS[cleaningType];
  
  // Use building shell rate for building shell projects
  const baseRate = projectType === 'building_shell' ? BUILDING_SHELL_RATE_PER_SQFT : BASE_RATE_PER_SQFT;
  const result = squareFootage * baseRate * projectMultiplier * cleaningMultiplier;
  
  calculationCache.set(cacheKey, result);
  return result;
}

function calculateTravelCost(distanceFromOffice: number): number {
  const cacheKey = generateCacheKey('travel', distanceFromOffice);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  // Use new hourly-based travel fee structure
  const result = calculateHourlyTravelFee(distanceFromOffice);
  
  calculationCache.set(cacheKey, result);
  return result;
}

function calculateOvernightCost(
  stayingOvernight: boolean,
  numberOfCleaners: number,
  numberOfNights: number,
  distanceFromOffice: number
): number {
  if (!stayingOvernight) return 0;

  const cacheKey = generateCacheKey('overnight', numberOfCleaners, numberOfNights, distanceFromOffice);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  // Hotel cost (2 people per room, with proper markup already applied)
  const hotelRooms = Math.ceil(numberOfCleaners / 2);
  const hotelCost = hotelRooms * HOTEL_COST_PER_NIGHT * numberOfNights;
  
  // Per diem cost (per person, with markup already applied)
  const perDiemCost = numberOfCleaners * PER_DIEM_PER_DAY * numberOfNights;
  
  // Additional vehicle costs for teams larger than 2 (using new hourly travel fee)
  let additionalVehicleCost = 0;
  if (numberOfCleaners > 2) {
    const additionalVehicles = Math.ceil(numberOfCleaners / 3) - 1;
    // Each additional vehicle needs the same travel fee
    additionalVehicleCost = additionalVehicles * calculateHourlyTravelFee(distanceFromOffice);
  }
  
  // Administrative fee for overnight coordination (5% of total costs)
  const subtotal = hotelCost + perDiemCost + additionalVehicleCost;
  const coordinationFee = subtotal * 0.05;
  
  const result = subtotal + coordinationFee;
  calculationCache.set(cacheKey, result);
  return result;
}

function calculatePressureWashingCost(
  needsPressureWashing: boolean,
  pressureWashingArea: number,
  pressureWashingType: 'soft_wash' | 'roof_wash' | 'driveway' | 'deck' | 'daily_rate'
): number {
  if (!needsPressureWashing) return 0;

  const cacheKey = generateCacheKey('pressureWashing', pressureWashingArea, pressureWashingType);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  let result = 0;

  switch (pressureWashingType) {
    case 'soft_wash':
      result = Math.max(pressureWashingArea * PRESSURE_WASHING_RATES.SOFT_WASH.rate, PRESSURE_WASHING_RATES.SOFT_WASH.minimum);
      break;
    case 'roof_wash':
      result = pressureWashingArea * PRESSURE_WASHING_RATES.ROOF_WASH.rate;
      break;
    case 'driveway':
      result = pressureWashingArea * PRESSURE_WASHING_RATES.DRIVEWAY.rate;
      break;
    case 'deck':
      result = pressureWashingArea * PRESSURE_WASHING_RATES.DECK.rate;
      break;
    case 'daily_rate':
      result = PRESSURE_WASHING_RATES.DAILY_RATE;
      break;
    default:
      result = 0;
  }
  
  calculationCache.set(cacheKey, result);
  return result;
}

function calculateChimneyWashCost(needsChimneyWash: boolean, chimneyCount: number): number {
  if (!needsChimneyWash || !chimneyCount || chimneyCount <= 0) return 0;
  return chimneyCount * PRESSURE_WASHING_RATES.CHIMNEY_WASH;
}

/**
 * Side and condition adjustments for standalone window cleaning.
 * A missing side selection is both sides. A missing condition is Standard Condition.
 * Final Cleaning and other callers keep the full rate from calculateWindowCleaningCost.
 */
export function standaloneWindowCleaningFactor(formData: {
  windowServiceSides?: WindowServiceSides;
  windowCondition?: WindowCondition;
}): number {
  const oneSide = formData.windowServiceSides === 'exterior' || formData.windowServiceSides === 'interior';
  const poor = formData.windowCondition === 'poor';
  return (oneSide ? 0.5 : 1) * (poor ? 1.15 : 1);
}

function calculateWindowCleaningCost(
  needsWindowCleaning: boolean,
  numberOfWindows: number = 0,
  numberOfLargeWindows: number = 0,
  numberOfHighAccessWindows: number = 0
): number {
  if (!needsWindowCleaning) return 0;

  const cacheKey = generateCacheKey(
    'windowCleaning',
    numberOfWindows,
    numberOfLargeWindows,
    numberOfHighAccessWindows
  );
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  const standardCost = numberOfWindows * WINDOW_CLEANING.COST_PER_WINDOW;
  const largeCost = numberOfLargeWindows * WINDOW_CLEANING.COST_PER_WINDOW * WINDOW_CLEANING.LARGE_WINDOW_MULTIPLIER;
  const highAccessCost = numberOfHighAccessWindows * WINDOW_CLEANING.COST_PER_WINDOW * WINDOW_CLEANING.HIGH_ACCESS_MULTIPLIER;
  
  const result = standardCost + largeCost + highAccessCost;
  calculationCache.set(cacheKey, result);
  return result;
}

function calculateDisplayCaseCost(projectType: ProjectType, numberOfDisplayCases: number): number {
  if (projectType !== 'jewelry_store' || numberOfDisplayCases <= 0) return 0;

  const cacheKey = generateCacheKey('displayCase', numberOfDisplayCases);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  const result = numberOfDisplayCases * DISPLAY_CASE.COST_PER_CASE;
  calculationCache.set(cacheKey, result);
  return result;
}

function calculatePaintingCost(
  needsPainting: boolean,
  paintingSquareFootage: number,
  paintingType: 'interior' | 'exterior' | 'both',
  paintingCoats: 1 | 2 = 1
): number {
  if (!needsPainting || !paintingSquareFootage || paintingSquareFootage <= 0) return 0;

  const cacheKey = generateCacheKey('painting', paintingSquareFootage, paintingType, paintingCoats);
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  let result = 0;
  if (paintingType === 'interior') {
    result = Math.max(paintingSquareFootage * PAINTING_RATES.INTERIOR_PER_SQFT, PAINTING_RATES.MINIMUM_JOB);
  } else if (paintingType === 'exterior') {
    result = Math.max(paintingSquareFootage * PAINTING_RATES.EXTERIOR_PER_SQFT, PAINTING_RATES.MINIMUM_JOB);
  } else {
    const interiorCost = paintingSquareFootage * PAINTING_RATES.INTERIOR_PER_SQFT;
    const exteriorCost = paintingSquareFootage * PAINTING_RATES.EXTERIOR_PER_SQFT;
    result = Math.max((interiorCost + exteriorCost) * PAINTING_RATES.BOTH_DISCOUNT, PAINTING_RATES.MINIMUM_JOB);
  }
  if (paintingCoats === 2) {
    result *= PAINTING_RATES.COAT_MULTIPLIER;
  }
  calculationCache.set(cacheKey, result);
  return result;
}

// ===================== PROJECT TYPE TIME MODIFIERS =====================

const PROJECT_TYPE_TIME_MODIFIERS: Record<ProjectType, number> = {
  restaurant: 1.3,
  fast_food: 1.3,
  medical: 1.4,
  retail: 1.2,
  office: 1.0,
  industrial: 1.1,
  educational: 1.25,
  hotel: 1.35,
  jewelry_store: 1.4,
  grocery_store: 1.3,
  hardware_store: 1.25,
  yoga_studio: 1.15,
  kids_fitness: 1.25,
  bakery: 1.35,
  interactive_toy_store: 1.45,
  church: 1.2,
  arcade: 1.3,
  coffee_shop: 1.25,
  fire_station: 1.35,
  other: 1.0,
  home_renovation: 1.4,
  building_shell: 1.1,
  assisted_living: 1.3,
  truck_stop: 1.36,
  luxury_garage: 1.4
} as const;

// ===================== OPTIMIZED HOURS CALCULATION =====================

function calculateEstimatedHours(
  squareFootage: number,
  projectType: ProjectType,
  cleaningType: CleaningType
): number {
  const cacheKey = generateCacheKey('hours', squareFootage, projectType, cleaningType);
  
  if (calculationCache.has(cacheKey)) {
    return calculationCache.get(cacheKey)!;
  }

  let baseHours: number;

  // Special handling for jewelry stores
  if (projectType === 'jewelry_store') {
    baseHours = calculateJewelryStoreHours(squareFootage);
  } else {
    baseHours = calculateStandardHours(squareFootage);
  }
  
  // Apply modifiers
  const projectModifier = PROJECT_TYPE_TIME_MODIFIERS[projectType];
  const cleaningModifier = CLEANING_TYPE_TIME_MULTIPLIERS[cleaningType];
  
  const result = Math.ceil(baseHours * projectModifier * cleaningModifier * 4) / 4;
  calculationCache.set(cacheKey, result);
  return result;
}

function calculateJewelryStoreHours(squareFootage: number): number {
  if (squareFootage <= 1000) {
    return squareFootage / 750;
  } else if (squareFootage <= 5000) {
    return (1000 / 750) + ((squareFootage - 1000) / 1000);
  } else {
    return (1000 / 750) + (4000 / 1000) + ((squareFootage - 5000) / 1200);
  }
}

function calculateStandardHours(squareFootage: number): number {
  if (squareFootage <= 10000) {
    return squareFootage / 1000;
  }
  
  // Optimized tier calculation for large projects
  const initialHours = 10;
  let remainingSqFt = squareFootage - 10000;
  let additionalHours = 0;
  
  // Process tiers efficiently
  const tiers = [
    { limit: 15000, rate: 0.85 },
    { limit: 25000, rate: 0.75 },
    { limit: Infinity, rate: 0.65 }
  ];
  
  for (const tier of tiers) {
    if (remainingSqFt <= 0) break;
    
    const tierSqFt = Math.min(remainingSqFt, tier.limit);
    additionalHours += (tierSqFt / 1000) * tier.rate;
    remainingSqFt -= tierSqFt;
  }
  
  return initialHours + additionalHours;
}

function calculateAdditionalHours(
  needsPressureWashing: boolean,
  pressureWashingArea: number,
  needsWindowCleaning: boolean,
  numberOfWindows: number = 0,
  numberOfLargeWindows: number = 0,
  numberOfHighAccessWindows: number = 0,
  projectType: ProjectType,
  numberOfDisplayCases: number = 0
): number {
  let additionalHours = 0;

  // Pressure washing hours
  if (needsPressureWashing && pressureWashingArea > 0) {
    additionalHours += pressureWashingArea / PRESSURE_WASHING.PRODUCTIVITY_SQFT_PER_HOUR;
  }

  // Window cleaning hours
  if (needsWindowCleaning) {
    const cappedStandard = Math.min(numberOfWindows, WINDOW_CLEANING.MAX_STANDARD_WINDOWS);
    const cappedLarge = Math.min(numberOfLargeWindows, WINDOW_CLEANING.MAX_LARGE_WINDOWS);
    const cappedHighAccess = Math.min(numberOfHighAccessWindows, WINDOW_CLEANING.MAX_HIGH_ACCESS_WINDOWS);
    
    const totalWindows = cappedStandard + (cappedLarge * 1.5) + (cappedHighAccess * 2);
    const windowHours = Math.min(totalWindows / WINDOW_CLEANING.WINDOWS_PER_HOUR, WINDOW_CLEANING.MAX_TOTAL_HOURS);
    additionalHours += windowHours;
  }

  // Display case hours
  if (projectType === 'jewelry_store' && numberOfDisplayCases > 0) {
    additionalHours += numberOfDisplayCases * DISPLAY_CASE.TIME_PER_CASE_HOURS;
  }

  return additionalHours;
}

// ===================== MAIN CALCULATION FUNCTION =====================

export function calculateEstimate(formData: FormData, salesTaxRate: number = SALES_TAX_RATE): EstimateData {
  // Destructure with optimized access
  const {
    projectType,
    cleaningType,
    squareFootage,
    hasVCT,
    vctSquareFootage,
    distanceFromOffice,
    gasPrice: rawGasPrice,
    applyMarkup,
    stayingOvernight,
    numberOfNights,
    numberOfCleaners,
    urgencyLevel,
    needsPressureWashing,
    pressureWashingArea,
    pressureWashingType,
    needsWindowCleaning,
    numberOfWindows = 0,
    numberOfLargeWindows = 0,
    numberOfHighAccessWindows = 0,
    numberOfDisplayCases = 0,
    needsPainting = false,
    paintingSquareFootage = 0,
    paintingType = 'interior',
    paintingCoats = 1,
    needsChimneyWash = false,
    chimneyCount = 0
  } = formData;

  // Normalize gas price once
  const gasPrice = typeof rawGasPrice === 'string' ? parseFloat(rawGasPrice) : (rawGasPrice || 3.50);

  // Get multipliers once
  const projectTypeMultiplier = PROJECT_TYPE_MULTIPLIERS[projectType];
  const cleaningTypeMultiplier = CLEANING_TYPE_MULTIPLIERS[cleaningType];
  const urgencyMultiplier = URGENCY_MULTIPLIERS[urgencyLevel] || 1;

  // Handle specialized cleaning types
  let basePrice = 0;
  let vctCost = 0;
  let pressureWashingCost = 0;
  let chimneyWashCost = 0;
  let windowCleaningCost = 0;
  let paintingCost = 0;
  let actualSquareFootage = squareFootage;
  let truckStopFacilityBasePrice: number | undefined;
  let truckStopFastFoodBasePrice: number | undefined;
  let principalSquareFootage = squareFootage;
  let billedVctSquareFootage = 0;

  if (cleaningType === 'vct_only') {
    // For VCT only service, use VCT square footage and VCT pricing
    actualSquareFootage = vctSquareFootage || 0;
    principalSquareFootage = 0;
    billedVctSquareFootage = actualSquareFootage;
    basePrice = 0; // No base cleaning price for VCT only
    vctCost = actualSquareFootage * getVCTCostPerSqFt(actualSquareFootage);
  } else if (cleaningType === 'window_cleaning_only') {
    // For window cleaning only, calculate based on windows and no base price
    actualSquareFootage = 0; // No square footage for window only
    basePrice = 0; // No base cleaning price for window only
    windowCleaningCost = calculateWindowCleaningCost(
      true, // Always needs window cleaning for this type
      numberOfWindows,
      numberOfLargeWindows,
      numberOfHighAccessWindows
    ) * standaloneWindowCleaningFactor(formData);
  } else if (cleaningType === 'pressure_washing') {
    // For pressure washing only, use pressure washing area and no base price
    actualSquareFootage = pressureWashingArea || 0;
    basePrice = 0; // No base cleaning price for pressure washing only
    pressureWashingCost = calculatePressureWashingCost(true, pressureWashingArea, pressureWashingType);
    chimneyWashCost = calculateChimneyWashCost(needsChimneyWash, chimneyCount);
  } else if (projectType === 'home_renovation' && formData.pricingMethod === 'room_based' && formData.rooms) {
    // Room-based pricing for home renovation projects
    basePrice = calculateRoomBasedPrice(formData.rooms, cleaningType);
    actualSquareFootage = formData.rooms.reduce((total, room) => {
      return total + (room.squareFootage || 0);
    }, 0);
    vctCost = hasVCT ? (vctSquareFootage || 0) * getVCTCostPerSqFt(vctSquareFootage || 0) : 0;
    pressureWashingCost = calculatePressureWashingCost(needsPressureWashing, pressureWashingArea, pressureWashingType);
    windowCleaningCost = calculateWindowCleaningCost(
      needsWindowCleaning,
      numberOfWindows,
      numberOfLargeWindows,
      numberOfHighAccessWindows
    );
  } else if (projectType === 'building_shell') {
    // Building shell projects - exterior structural cleanup only
    // Pricing is NOT based on square footage, but on structural elements and windows
    // Base price for structural cleanup (fixed cost regardless of size)
    const BUILDING_SHELL_BASE_PRICE = 850; // Base structural cleanup fee
    const projectMultiplier = PROJECT_TYPE_MULTIPLIERS[projectType];
    const cleaningMultiplier = CLEANING_TYPE_MULTIPLIERS[cleaningType];
    
    // Base price is fixed, not based on square footage
    basePrice = BUILDING_SHELL_BASE_PRICE * projectMultiplier * cleaningMultiplier;
    actualSquareFootage = 0; // Not used for pricing
    
    // Building shell can have windows and pressure washing
    vctCost = 0; // Building shell doesn't have VCT flooring
    pressureWashingCost = calculatePressureWashingCost(needsPressureWashing, pressureWashingArea, pressureWashingType);
    windowCleaningCost = calculateWindowCleaningCost(
      needsWindowCleaning,
      numberOfWindows,
      numberOfLargeWindows,
      numberOfHighAccessWindows
    );
  } else if (projectType === 'assisted_living') {
    // Assisted living facilities - pricing based on bed/baths and windows
    const numberOfBedBaths = formData.numberOfBedBaths || 0;
    const projectMultiplier = PROJECT_TYPE_MULTIPLIERS[projectType];
    const cleaningMultiplier = CLEANING_TYPE_MULTIPLIERS[cleaningType];
    
    // Base price = (bed/bath units * cost per unit + base facility fee) * multipliers
    const bedBathCost = numberOfBedBaths * ASSISTED_LIVING_PRICING.COST_PER_BED_BATH;
    const facilityBasePrice = ASSISTED_LIVING_PRICING.BASE_FACILITY_FEE;
    basePrice = (bedBathCost + facilityBasePrice) * projectMultiplier * cleaningMultiplier;
    actualSquareFootage = 0; // Not used for pricing
    
    // Assisted living can have windows, but typically no VCT or pressure washing
    vctCost = 0;
    pressureWashingCost = calculatePressureWashingCost(needsPressureWashing, pressureWashingArea, pressureWashingType);
    // Windows are required for assisted living, so always calculate if provided
    windowCleaningCost = calculateWindowCleaningCost(
      needsWindowCleaning || numberOfWindows > 0,
      numberOfWindows,
      numberOfLargeWindows,
      numberOfHighAccessWindows
    );
  } else {
    // Traditional cleaning: VCT area is pulled out of building sq ft (not stacked on top)
    const floorSplit = splitPrincipalAndVctSqFt(squareFootage, hasVCT, vctSquareFootage || 0);
    principalSquareFootage = floorSplit.principal;
    billedVctSquareFootage = floorSplit.vct;
    actualSquareFootage = floorSplit.principal;

    if (projectType === 'truck_stop') {
      truckStopFacilityBasePrice = calculateBasePrice(floorSplit.principal, 'truck_stop', cleaningType);
      const ffSqft =
        formData.truckStopIncludesFastFood ? formData.truckStopFastFoodSquareFootage ?? 0 : 0;
      truckStopFastFoodBasePrice =
        ffSqft > 0 ? calculateBasePrice(ffSqft, 'fast_food', cleaningType) : 0;
      basePrice = truckStopFacilityBasePrice + truckStopFastFoodBasePrice;
    } else {
      basePrice = calculateBasePrice(floorSplit.principal, projectType, cleaningType);
    }
    vctCost = billedVctSquareFootage > 0 ? billedVctSquareFootage * getVCTCostPerSqFt(billedVctSquareFootage) : 0;
    pressureWashingCost = calculatePressureWashingCost(needsPressureWashing, pressureWashingArea, pressureWashingType);
    windowCleaningCost = calculateWindowCleaningCost(
      needsWindowCleaning,
      numberOfWindows,
      numberOfLargeWindows,
      numberOfHighAccessWindows
    );
  }

  const travelCost = calculateTravelCost(distanceFromOffice);
  const overnightCost = calculateOvernightCost(stayingOvernight, numberOfCleaners, numberOfNights, distanceFromOffice);
  const displayCaseCost = calculateDisplayCaseCost(projectType, numberOfDisplayCases);
  const paintingCoatsNum = Number(paintingCoats) === 2 ? 2 : 1;
  paintingCost = calculatePaintingCost(needsPainting, paintingSquareFootage, paintingType, paintingCoatsNum);

  // Business fees (always included)
  const schedulingFee = SCHEDULING_FEE;
  const invoicingFee = INVOICING_FEE;

  const mobilizationSqFt =
    projectType === 'truck_stop' &&
    formData.truckStopIncludesFastFood &&
    (formData.truckStopFastFoodSquareFootage ?? 0) > 0
      ? squareFootage + (formData.truckStopFastFoodSquareFootage ?? 0)
      : squareFootage;

  // Calculate mobilization fee
  let mobilizationFee = 0;
  if (cleaningType === 'window_cleaning_only') {
    // Window-only jobs have no meaningful building size or project type to scale mobilization by.
    mobilizationFee = Math.max(0, WINDOW_CLEANING_MINIMUM_CHARGE - windowCleaningCost * urgencyMultiplier);
  } else if (formData.mobilizationType === 'auto') {
    mobilizationFee = calculateMobilizationFee(mobilizationSqFt, projectType);
  } else if (formData.mobilizationType === 'small') {
    mobilizationFee = MOBILIZATION_FEES.small;
  } else if (formData.mobilizationType === 'medium') {
    mobilizationFee = MOBILIZATION_FEES.medium;
  } else if (formData.mobilizationType === 'large') {
    mobilizationFee = MOBILIZATION_FEES.large;
  } else if (formData.mobilizationType === 'complex') {
    mobilizationFee = MOBILIZATION_FEES.complex;
  } else if (formData.customMobilizationFee) {
    mobilizationFee = formData.customMobilizationFee;
  } else {
    // Default to auto calculation if no option selected
    mobilizationFee = calculateMobilizationFee(mobilizationSqFt, projectType);
  }

  // Calculate totals - business fees should not be subject to urgency multiplier
  const laborCosts = (
    basePrice + vctCost + travelCost + overnightCost + 
    pressureWashingCost + chimneyWashCost + windowCleaningCost + paintingCost + displayCaseCost
  ) * urgencyMultiplier;
  
  const businessFees = schedulingFee + invoicingFee + mobilizationFee; // Fixed costs, not subject to urgency
  
  const totalBeforeMarkup = laborCosts + businessFees;

  // Apply professional markup if enabled
  const markupAmount = applyMarkup ? totalBeforeMarkup * MARKUP_PERCENTAGE : 0;
  const totalWithMarkup = totalBeforeMarkup + markupAmount;
  const taxRate = Number.isFinite(salesTaxRate) ? salesTaxRate : SALES_TAX_RATE;
  const salesTax = totalWithMarkup * taxRate;
  const totalPrice = totalWithMarkup + salesTax;

  // Calculate hours using appropriate method for different project types
  let baseHours = 0;
  if (projectType === 'home_renovation' && formData.pricingMethod === 'room_based' && formData.rooms) {
    // Room-based hours calculation for home renovation
    baseHours = calculateRoomBasedHours(formData.rooms, cleaningType);
  } else if (projectType === 'building_shell') {
    // Building shell projects: fixed base hours based on structural cleanup scope
    // Base structural cleanup typically takes 8-12 hours depending on cleaning type
    const BUILDING_SHELL_BASE_HOURS = 10; // Base hours for structural cleanup
    const cleaningModifier = CLEANING_TYPE_TIME_MULTIPLIERS[cleaningType];
    baseHours = BUILDING_SHELL_BASE_HOURS * cleaningModifier;
  } else if (projectType === 'assisted_living') {
    // Assisted living: hours based on bed/baths and facility areas
    const numberOfBedBaths = formData.numberOfBedBaths || 0;
    const cleaningModifier = CLEANING_TYPE_TIME_MULTIPLIERS[cleaningType];
    const bedBathHours = numberOfBedBaths * ASSISTED_LIVING_PRICING.TIME_PER_BED_BATH_HOURS;
    const facilityBaseHours = 8; // Base hours for cafeteria, laundry, utility, common areas
    baseHours = (bedBathHours + facilityBaseHours) * cleaningModifier;
  } else if (projectType === 'truck_stop') {
    baseHours = calculateEstimatedHours(principalSquareFootage, 'truck_stop', cleaningType);
    const ffSq =
      formData.truckStopIncludesFastFood ? formData.truckStopFastFoodSquareFootage ?? 0 : 0;
    if (ffSq > 0) {
      baseHours += calculateEstimatedHours(ffSq, 'fast_food', cleaningType);
    }
  } else {
    // Standard square footage-based hours calculation
    baseHours = calculateEstimatedHours(actualSquareFootage, projectType, cleaningType);
  }
  
  // For specialized services, calculate additional hours based on service type
  let additionalHours = 0;
  if (cleaningType === 'pressure_washing') {
    additionalHours = calculateAdditionalHours(true, pressureWashingArea, false, 0, 0, 0, projectType, numberOfDisplayCases);
  } else if (cleaningType === 'window_cleaning_only') {
    additionalHours = calculateAdditionalHours(false, 0, true, numberOfWindows, numberOfLargeWindows, numberOfHighAccessWindows, projectType, numberOfDisplayCases);
  } else {
    additionalHours = calculateAdditionalHours(
    needsPressureWashing,
    pressureWashingArea,
    needsWindowCleaning,
    numberOfWindows,
    numberOfLargeWindows,
    numberOfHighAccessWindows,
    projectType,
    numberOfDisplayCases
  );
  }

  if (cleaningType !== 'vct_only' && billedVctSquareFootage > 0) {
    additionalHours += billedVctSquareFootage / VCT_SQFT_PER_HOUR;
  }
  
  const estimatedHours = baseHours + additionalHours;

  // Calculate price per square foot (use actual relevant footage)
  let relevantFootage =
    actualSquareFootage > 0 ? actualSquareFootage : squareFootage > 0 ? squareFootage : 1;
  if (
    projectType === 'truck_stop' &&
    formData.truckStopIncludesFastFood &&
    (formData.truckStopFastFoodSquareFootage ?? 0) > 0
  ) {
    relevantFootage = squareFootage + (formData.truckStopFastFoodSquareFootage ?? 0);
  }
  if (
    billedVctSquareFootage > 0 &&
    cleaningType !== 'vct_only' &&
    squareFootage > 0
  ) {
    relevantFootage = squareFootage;
  }
  const pricePerSquareFoot = totalPrice / relevantFootage;

  // Return optimized estimate data
  const estimateData: EstimateData = {
    basePrice,
    cleaningTypeMultiplier,
    projectTypeMultiplier,
    vctCost,
    travelCost,
    overnightCost,
    urgencyMultiplier,
    totalBeforeMarkup,
    markup: markupAmount,
    salesTax,
    salesTaxRate: taxRate,
    totalPrice,
    estimatedHours,
    pricePerSquareFoot,
    timeToCompleteInDays: Math.ceil(estimatedHours / 8), // Assuming 8-hour work days
    pressureWashingCost,
    chimneyWashCost,
    windowCleaningCost,
    paintingCost,
    displayCaseCost,
    schedulingFee,
    invoicingFee,
    mobilizationFee,
    aiRecommendations: [],
    truckStopFacilityBasePrice:
      projectType === 'truck_stop' ? truckStopFacilityBasePrice ?? 0 : undefined,
    truckStopFastFoodBasePrice:
      projectType === 'truck_stop' ? truckStopFastFoodBasePrice ?? 0 : undefined,
    principalSquareFootage,
    billedVctSquareFootage,
  };
  
  return estimateData;
}

// ===================== UTILITY FUNCTIONS =====================

export function recalculateHours(
  squareFootage: number, 
  projectType: ProjectType,
  cleaningType: CleaningType = 'final'
): number {
  return calculateEstimatedHours(squareFootage, projectType, cleaningType);
}

// Cache management
export function clearCalculationCache(): void {
  calculationCache.clear();
}

export function getCacheSize(): number {
  return calculationCache.size;
} 