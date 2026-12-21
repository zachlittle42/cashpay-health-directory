import { z } from 'zod';

export const emailCaptureSchema = z.object({
  email: z.string().max(254, 'Email is too long').email('Please enter a valid email address'),
});

const VALID_CATEGORIES = [
  'stem_cells', 'glp1', 'trt', 'longevity', 'dental',
  'hair_transplant', 'cosmetic', 'labs', 'other',
] as const;

export const inquiryFormSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100, 'Name is too long'),
  email: z.string().max(254, 'Email is too long').email('Please enter a valid email address'),
  category: z.enum(VALID_CATEGORIES, { error: 'Please select a valid category' }),
  condition: z.string().max(200, 'Condition is too long').optional(),
  message: z.string().max(2000, 'Message is too long').optional(),
});

// Single-line fields: a line break could forge another line of the notification.
const oneLine = /^[^\r\n\v\f\u0085\u2028\u2029]*$/;
// Invisible-only or direction-changing listing text cannot identify a clinic.
// Keep genuine non-Latin names, including joiners within them.
const visibleListingText = new RegExp('[^\\p{White_Space}\\p{Default_Ignorable_Code_Point}\\p{C}\\p{M}]', 'u');
const listingName = z.string().trim().max(160).regex(oneLine).regex(visibleListingText).regex(/^[^\u202a-\u202e\u2066-\u2069]*$/);
const QUOTE_TIMEFRAMES = ['asap', 'within_3_months', 'later', 'researching'] as const;

export const quoteRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100, 'Name is too long').regex(oneLine, 'Please keep your name on one line'),
  email: z.string().max(254, 'Email is too long').email('Please enter a valid email address'),
  service: z.string().trim().min(2, 'Tell us what you need a quote for').max(120, 'Please describe what you need in fewer words').regex(oneLine, 'Please keep what you need on one line'),
  phone: z.string().trim().max(30, 'Phone number is too long').regex(oneLine, 'Please enter a valid phone number')
    .refine(value => (value.match(/\d/g) || []).length >= 7, 'Please enter a valid phone number').optional(),
  location: z.string().trim().max(120, 'Location is too long').regex(oneLine, 'Please keep the location on one line').optional(),
  // What the page fills in is context, not a reason to turn a request away.
  timeframe: z.enum(QUOTE_TIMEFRAMES).optional().catch(undefined),
  message: z.string().max(2000, 'Message is too long').optional(),
  clinicId: z.string().regex(/^c_[0-9a-f]{6,16}$/).optional().catch(undefined),
  clinicName: listingName.optional().catch(undefined),
  shareWithClinics: z.boolean(),
});

export type EmailCaptureData = z.infer<typeof emailCaptureSchema>;
export type InquiryFormData = z.infer<typeof inquiryFormSchema>;
export type QuoteRequestData = z.infer<typeof quoteRequestSchema>;
