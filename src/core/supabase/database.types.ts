// Generado con `npm run db:types` a partir del esquema local (supabase/migrations).
// NO editar a mano: se regenera tras cada migración y el CI comprueba que está al día.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "access_logs": {
                  Row: {
                    "action": Database["public"]['Enums']["access_action"],"actor_id": string | null,"at": string,"id": number,"resource_id": string | null,"resource_type": string | null,"subject_id": string,"via": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": Database["public"]['Enums']["access_action"],"actor_id"?: string | null,"at"?: string,"id"?: never,"resource_id"?: string | null,"resource_type"?: string | null,"subject_id": string,"via"?: string
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["access_action"],"actor_id"?: string | null,"at"?: string,"id"?: never,"resource_id"?: string | null,"resource_type"?: string | null,"subject_id"?: string,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "access_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "access_logs_subject_id_fkey"
      columns: ["subject_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_config": {
                  Row: {
                    "key": string,"updated_at": string,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"updated_at"?: string,"value": NonNullable<Json>
                  }
                  Update: {
                    "key"?: string,"updated_at"?: string,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"body_measurements": {
                  Row: {
                    "client_id": string,"client_role": Database["public"]['Enums']["user_role"],"client_updated_at": string,"created_at": string,"id": string,"local_date": string,"note": string | null,"type": Database["public"]['Enums']["measure_type"],"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"id": string,"local_date": string,"note"?: string | null,"type": Database["public"]['Enums']["measure_type"],"value": number
                  }
                  Update: {
                    "client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"id"?: string,"local_date"?: string,"note"?: string | null,"type"?: Database["public"]['Enums']["measure_type"],"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "body_measurements_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"checkin_answers": {
                  Row: {
                    "checkin_id": string,"client_id": string,"created_at": string,"id": string,"professional_id": string,"question_id": string,"question_label": string,"question_type": Database["public"]['Enums']["question_type"],"value_json": Json | null,"value_number": number | null,"value_text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checkin_id": string,"client_id": string,"created_at"?: string,"id"?: string,"professional_id": string,"question_id": string,"question_label": string,"question_type": Database["public"]['Enums']["question_type"],"value_json"?: Json | null,"value_number"?: number | null,"value_text"?: string | null
                  }
                  Update: {
                    "checkin_id"?: string,"client_id"?: string,"created_at"?: string,"id"?: string,"professional_id"?: string,"question_id"?: string,"question_label"?: string,"question_type"?: Database["public"]['Enums']["question_type"],"value_json"?: Json | null,"value_number"?: number | null,"value_text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "checkin_answers_checkin_fkey"
      columns: ["checkin_id","client_id","professional_id"]
isOneToOne: false
      referencedRelation: "checkins"
      referencedColumns: ["id","client_id","professional_id"]
    }
                  ]
                },"checkin_questions": {
                  Row: {
                    "archived_at": string | null,"config": NonNullable<Json>,"created_at": string,"help": string | null,"id": string,"label": string,"position": number,"required": boolean,"template_id": string,"type": Database["public"]['Enums']["question_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"config"?: NonNullable<Json>,"created_at"?: string,"help"?: string | null,"id"?: string,"label": string,"position": number,"required"?: boolean,"template_id": string,"type": Database["public"]['Enums']["question_type"]
                  }
                  Update: {
                    "archived_at"?: string | null,"config"?: NonNullable<Json>,"created_at"?: string,"help"?: string | null,"id"?: string,"label"?: string,"position"?: number,"required"?: boolean,"template_id"?: string,"type"?: Database["public"]['Enums']["question_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "checkin_questions_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "checkin_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"checkin_templates": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"is_default": boolean,"name": string,"professional_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"is_default"?: boolean,"name": string,"professional_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"is_default"?: boolean,"name"?: string,"professional_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "checkin_templates_professional_id_fkey"
      columns: ["professional_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"checkins": {
                  Row: {
                    "client_id": string,"client_role": Database["public"]['Enums']["user_role"],"client_updated_at": string,"created_at": string,"due_on": string,"id": string,"professional_feedback": string | null,"professional_id": string,"reviewed_at": string | null,"status": Database["public"]['Enums']["checkin_status"],"submitted_at": string | null,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"due_on": string,"id"?: string,"professional_feedback"?: string | null,"professional_id": string,"reviewed_at"?: string | null,"status"?: Database["public"]['Enums']["checkin_status"],"submitted_at"?: string | null,"template_id": string
                  }
                  Update: {
                    "client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"due_on"?: string,"id"?: string,"professional_feedback"?: string | null,"professional_id"?: string,"reviewed_at"?: string | null,"status"?: Database["public"]['Enums']["checkin_status"],"submitted_at"?: string | null,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "checkins_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"client_activity": {
                  Row: {
                    "adherence_7d": number | null,"adherence_computed_at": string | null,"client_id": string,"last_activity_at": string | null,"last_checkin_at": string | null,"last_weight_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "adherence_7d"?: number | null,"adherence_computed_at"?: string | null,"client_id": string,"last_activity_at"?: string | null,"last_checkin_at"?: string | null,"last_weight_on"?: string | null
                  }
                  Update: {
                    "adherence_7d"?: number | null,"adherence_computed_at"?: string | null,"client_id"?: string,"last_activity_at"?: string | null,"last_checkin_at"?: string | null,"last_weight_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_activity_client_id_fkey"
      columns: ["client_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"client_links": {
                  Row: {
                    "checkin_template_id": string | null,"checkin_weekday": number | null,"client_id": string,"client_role": Database["public"]['Enums']["user_role"],"created_at": string,"ended_at": string | null,"ended_by": string | null,"id": string,"invitation_id": string | null,"professional_id": string,"started_at": string | null,"status": Database["public"]['Enums']["link_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "checkin_template_id"?: string | null,"checkin_weekday"?: number | null,"client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"created_at"?: string,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"invitation_id"?: string | null,"professional_id": string,"started_at"?: string | null,"status": Database["public"]['Enums']["link_status"]
                  }
                  Update: {
                    "checkin_template_id"?: string | null,"checkin_weekday"?: number | null,"client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"created_at"?: string,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"invitation_id"?: string | null,"professional_id"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["link_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_links_checkin_template_fkey"
      columns: ["checkin_template_id","professional_id"]
isOneToOne: false
      referencedRelation: "checkin_templates"
      referencedColumns: ["id","professional_id"]
    },{
      foreignKeyName: "client_links_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    },{
      foreignKeyName: "client_links_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_links_invitation_fkey"
      columns: ["invitation_id","professional_id","client_id"]
isOneToOne: false
      referencedRelation: "invitations"
      referencedColumns: ["id","professional_id","redeemed_by"]
    },{
      foreignKeyName: "client_links_professional_id_fkey"
      columns: ["professional_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"client_profiles": {
                  Row: {
                    "birth_date": string | null,"goal_text": string | null,"height_cm": number | null,"role": Database["public"]['Enums']["user_role"],"sex": Database["public"]['Enums']["sex"] | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "birth_date"?: string | null,"goal_text"?: string | null,"height_cm"?: number | null,"role"?: Database["public"]['Enums']["user_role"],"sex"?: Database["public"]['Enums']["sex"] | null,"user_id": string
                  }
                  Update: {
                    "birth_date"?: string | null,"goal_text"?: string | null,"height_cm"?: number | null,"role"?: Database["public"]['Enums']["user_role"],"sex"?: Database["public"]['Enums']["sex"] | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_profiles_profile_fkey"
      columns: ["user_id","role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"consents": {
                  Row: {
                    "granted": boolean,"granted_at": string,"id": number,"policy_version": string,"purpose": Database["public"]['Enums']["consent_purpose"],"source": string,"text_hash": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted": boolean,"granted_at"?: string,"id"?: never,"policy_version": string,"purpose": Database["public"]['Enums']["consent_purpose"],"source"?: string,"text_hash"?: string | null,"user_id": string
                  }
                  Update: {
                    "granted"?: boolean,"granted_at"?: string,"id"?: never,"policy_version"?: string,"purpose"?: Database["public"]['Enums']["consent_purpose"],"source"?: string,"text_hash"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "consents_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"data_exports": {
                  Row: {
                    "expires_at": string | null,"files": number,"id": string,"last_photo_id": string | null,"ready_at": string | null,"requested_at": string,"storage_path": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "expires_at"?: string | null,"files"?: number,"id"?: string,"last_photo_id"?: string | null,"ready_at"?: string | null,"requested_at"?: string,"storage_path"?: string | null,"user_id": string
                  }
                  Update: {
                    "expires_at"?: string | null,"files"?: number,"id"?: string,"last_photo_id"?: string | null,"ready_at"?: string | null,"requested_at"?: string,"storage_path"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "data_exports_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"deletion_requests": {
                  Row: {
                    "cancelled_at": string | null,"completed_at": string | null,"execute_after": string,"id": string,"requested_at": string,"started_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"completed_at"?: string | null,"execute_after"?: string,"id"?: string,"requested_at"?: string,"started_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"completed_at"?: string | null,"execute_after"?: string,"id"?: string,"requested_at"?: string,"started_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deletion_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"diet_meal_items": {
                  Row: {
                    "carbs_g": number,"created_at": string,"fat_g": number,"fiber_g": number | null,"food_id": string | null,"food_name": string,"id": string,"kcal": number,"meal_id": string,"notes": string | null,"plan_id": string,"portion_id": string | null,"position": number,"protein_g": number,"quantity_g": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g": number,"created_at"?: string,"fat_g": number,"fiber_g"?: number | null,"food_id"?: string | null,"food_name": string,"id"?: string,"kcal": number,"meal_id": string,"notes"?: string | null,"plan_id": string,"portion_id"?: string | null,"position": number,"protein_g": number,"quantity_g": number,"updated_at"?: string
                  }
                  Update: {
                    "carbs_g"?: number,"created_at"?: string,"fat_g"?: number,"fiber_g"?: number | null,"food_id"?: string | null,"food_name"?: string,"id"?: string,"kcal"?: number,"meal_id"?: string,"notes"?: string | null,"plan_id"?: string,"portion_id"?: string | null,"position"?: number,"protein_g"?: number,"quantity_g"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "diet_meal_items_food_id_fkey"
      columns: ["food_id"]
isOneToOne: false
      referencedRelation: "foods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "diet_meal_items_meal_fkey"
      columns: ["meal_id","plan_id"]
isOneToOne: false
      referencedRelation: "diet_meals"
      referencedColumns: ["id","plan_id"]
    }
                  ]
                },"diet_meals": {
                  Row: {
                    "created_at": string,"id": string,"label": string | null,"meal_type": Database["public"]['Enums']["meal_type"],"notes": string | null,"plan_day_id": string,"plan_id": string,"position": number,"time_hint": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"label"?: string | null,"meal_type": Database["public"]['Enums']["meal_type"],"notes"?: string | null,"plan_day_id": string,"plan_id": string,"position": number,"time_hint"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"label"?: string | null,"meal_type"?: Database["public"]['Enums']["meal_type"],"notes"?: string | null,"plan_day_id"?: string,"plan_id"?: string,"position"?: number,"time_hint"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "diet_meals_day_fkey"
      columns: ["plan_day_id","plan_id"]
isOneToOne: false
      referencedRelation: "plan_days"
      referencedColumns: ["id","plan_id"]
    }
                  ]
                },"exercises": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"equipment": string | null,"id": string,"instructions": string | null,"locale": string,"muscle_group": string | null,"name": string,"owner_id": string | null,"source": string,"source_ref": string | null,"updated_at": string,"video_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"equipment"?: string | null,"id"?: string,"instructions"?: string | null,"locale"?: string,"muscle_group"?: string | null,"name": string,"owner_id"?: string | null,"source"?: string,"source_ref"?: string | null,"updated_at"?: string,"video_url"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"equipment"?: string | null,"id"?: string,"instructions"?: string | null,"locale"?: string,"muscle_group"?: string | null,"name"?: string,"owner_id"?: string | null,"source"?: string,"source_ref"?: string | null,"updated_at"?: string,"video_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercises_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"food_portions": {
                  Row: {
                    "created_at": string,"food_id": string,"grams": number,"id": string,"label": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"food_id": string,"grams": number,"id"?: string,"label": string
                  }
                  Update: {
                    "created_at"?: string,"food_id"?: string,"grams"?: number,"id"?: string,"label"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "food_portions_food_id_fkey"
      columns: ["food_id"]
isOneToOne: false
      referencedRelation: "foods"
      referencedColumns: ["id"]
    }
                  ]
                },"foods": {
                  Row: {
                    "archived_at": string | null,"brand": string | null,"carbs_100g": number,"created_at": string,"fat_100g": number,"fiber_100g": number | null,"id": string,"kcal_100g": number,"locale": string,"name": string,"owner_id": string | null,"protein_100g": number,"source": string,"source_ref": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"brand"?: string | null,"carbs_100g": number,"created_at"?: string,"fat_100g": number,"fiber_100g"?: number | null,"id"?: string,"kcal_100g": number,"locale"?: string,"name": string,"owner_id"?: string | null,"protein_100g": number,"source"?: string,"source_ref"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"brand"?: string | null,"carbs_100g"?: number,"created_at"?: string,"fat_100g"?: number,"fiber_100g"?: number | null,"id"?: string,"kcal_100g"?: number,"locale"?: string,"name"?: string,"owner_id"?: string | null,"protein_100g"?: number,"source"?: string,"source_ref"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "foods_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "code": string,"created_at": string,"expires_at": string,"id": string,"professional_id": string,"redeemed_at": string | null,"redeemed_by": string | null,"status": Database["public"]['Enums']["invitation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"expires_at"?: string,"id"?: string,"professional_id": string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"status"?: Database["public"]['Enums']["invitation_status"]
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"professional_id"?: string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"status"?: Database["public"]['Enums']["invitation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_professional_id_fkey"
      columns: ["professional_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "invitations_redeemed_by_fkey"
      columns: ["redeemed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"meal_completions": {
                  Row: {
                    "client_id": string,"client_role": Database["public"]['Enums']["user_role"],"client_updated_at": string,"created_at": string,"id": string,"local_date": string,"meal_id": string,"plan_id": string,"status": Database["public"]['Enums']["completion_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"id": string,"local_date": string,"meal_id": string,"plan_id": string,"status"?: Database["public"]['Enums']["completion_status"]
                  }
                  Update: {
                    "client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"id"?: string,"local_date"?: string,"meal_id"?: string,"plan_id"?: string,"status"?: Database["public"]['Enums']["completion_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "meal_completions_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"notification_preferences": {
                  Row: {
                    "created_at": string,"enabled": boolean,"kind": Database["public"]['Enums']["notification_kind"],"quiet_end": string | null,"quiet_start": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enabled"?: boolean,"kind": Database["public"]['Enums']["notification_kind"],"quiet_end"?: string | null,"quiet_start"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"enabled"?: boolean,"kind"?: Database["public"]['Enums']["notification_kind"],"quiet_end"?: string | null,"quiet_start"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "attempts": number,"claimed_at": string | null,"created_at": string,"dedupe_key": string | null,"error": string | null,"expo_ticket_id": string | null,"id": string,"kind": Database["public"]['Enums']["notification_kind"],"payload": NonNullable<Json>,"read_at": string | null,"scheduled_for": string,"sent_at": string | null,"status": Database["public"]['Enums']["notification_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"error"?: string | null,"expo_ticket_id"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["notification_kind"],"payload"?: NonNullable<Json>,"read_at"?: string | null,"scheduled_for"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"],"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"error"?: string | null,"expo_ticket_id"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["notification_kind"],"payload"?: NonNullable<Json>,"read_at"?: string | null,"scheduled_for"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_days": {
                  Row: {
                    "created_at": string,"id": string,"name": string | null,"plan_id": string,"position": number,"updated_at": string,"weekdays": (number)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"plan_id": string,"position": number,"updated_at"?: string,"weekdays"?: (number)[] | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"plan_id"?: string,"position"?: number,"updated_at"?: string,"weekdays"?: (number)[] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_days_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "carbs_target_g": number | null,"client_id": string | null,"created_at": string,"description": string | null,"ends_on": string | null,"fat_target_g": number | null,"id": string,"kcal_target": number | null,"kind": Database["public"]['Enums']["plan_kind"],"name": string,"professional_id": string | null,"protein_target_g": number | null,"published_at": string | null,"source_template_id": string | null,"starts_on": string | null,"status": Database["public"]['Enums']["plan_status"],"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_target_g"?: number | null,"client_id"?: string | null,"created_at"?: string,"description"?: string | null,"ends_on"?: string | null,"fat_target_g"?: number | null,"id"?: string,"kcal_target"?: number | null,"kind": Database["public"]['Enums']["plan_kind"],"name": string,"professional_id"?: string | null,"protein_target_g"?: number | null,"published_at"?: string | null,"source_template_id"?: string | null,"starts_on"?: string | null,"status"?: Database["public"]['Enums']["plan_status"],"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "carbs_target_g"?: number | null,"client_id"?: string | null,"created_at"?: string,"description"?: string | null,"ends_on"?: string | null,"fat_target_g"?: number | null,"id"?: string,"kcal_target"?: number | null,"kind"?: Database["public"]['Enums']["plan_kind"],"name"?: string,"professional_id"?: string | null,"protein_target_g"?: number | null,"published_at"?: string | null,"source_template_id"?: string | null,"starts_on"?: string | null,"status"?: Database["public"]['Enums']["plan_status"],"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "plans_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plans_professional_id_fkey"
      columns: ["professional_id"]
isOneToOne: false
      referencedRelation: "professional_profiles"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "plans_source_template_id_fkey"
      columns: ["source_template_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                },"professional_profiles": {
                  Row: {
                    "bio": string | null,"business_name": string | null,"inactivity_threshold_days": number,"registration_number": string | null,"role": Database["public"]['Enums']["user_role"],"specialties": (Database["public"]['Enums']["specialty"])[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bio"?: string | null,"business_name"?: string | null,"inactivity_threshold_days"?: number,"registration_number"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"specialties": (Database["public"]['Enums']["specialty"])[],"user_id": string
                  }
                  Update: {
                    "bio"?: string | null,"business_name"?: string | null,"inactivity_threshold_days"?: number,"registration_number"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"specialties"?: (Database["public"]['Enums']["specialty"])[],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "professional_profiles_profile_fkey"
      columns: ["user_id","role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_path": string | null,"created_at": string,"deleted_at": string | null,"full_name": string | null,"id": string,"locale": string,"onboarding_completed_at": string | null,"role": Database["public"]['Enums']["user_role"] | null,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"full_name"?: string | null,"id": string,"locale"?: string,"onboarding_completed_at"?: string | null,"role"?: Database["public"]['Enums']["user_role"] | null,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "avatar_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"full_name"?: string | null,"id"?: string,"locale"?: string,"onboarding_completed_at"?: string | null,"role"?: Database["public"]['Enums']["user_role"] | null,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"progress_photos": {
                  Row: {
                    "client_id": string,"client_role": Database["public"]['Enums']["user_role"],"created_at": string,"height": number,"id": string,"local_date": string,"pose": Database["public"]['Enums']["photo_pose"],"size_bytes": number,"storage_path": string,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"created_at"?: string,"height": number,"id": string,"local_date": string,"pose": Database["public"]['Enums']["photo_pose"],"size_bytes": number,"storage_path": string,"width": number
                  }
                  Update: {
                    "client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"created_at"?: string,"height"?: number,"id"?: string,"local_date"?: string,"pose"?: Database["public"]['Enums']["photo_pose"],"size_bytes"?: number,"storage_path"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "progress_photos_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"push_tokens": {
                  Row: {
                    "created_at": string,"device_label": string | null,"expo_token": string,"id": string,"invalidated_at": string | null,"last_seen_at": string,"platform": string,"revoked_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"device_label"?: string | null,"expo_token": string,"id"?: string,"invalidated_at"?: string | null,"last_seen_at"?: string,"platform": string,"revoked_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"device_label"?: string | null,"expo_token"?: string,"id"?: string,"invalidated_at"?: string | null,"last_seen_at"?: string,"platform"?: string,"revoked_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_tokens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reminders": {
                  Row: {
                    "created_at": string,"enabled": boolean,"id": string,"kind": string,"local_time": string,"user_id": string,"weekdays": (number)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enabled"?: boolean,"id"?: string,"kind": string,"local_time": string,"user_id": string,"weekdays"?: (number)[] | null
                  }
                  Update: {
                    "created_at"?: string,"enabled"?: boolean,"id"?: string,"kind"?: string,"local_time"?: string,"user_id"?: string,"weekdays"?: (number)[] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reminders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"routine_exercises": {
                  Row: {
                    "created_at": string,"exercise_id": string | null,"exercise_name": string,"id": string,"notes": string | null,"plan_day_id": string,"plan_id": string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds": number | null,"sets": number,"target_rpe": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"exercise_id"?: string | null,"exercise_name": string,"id"?: string,"notes"?: string | null,"plan_day_id": string,"plan_id": string,"position": number,"reps_max": number,"reps_min": number,"rest_seconds"?: number | null,"sets": number,"target_rpe"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: string | null,"exercise_name"?: string,"id"?: string,"notes"?: string | null,"plan_day_id"?: string,"plan_id"?: string,"position"?: number,"reps_max"?: number,"reps_min"?: number,"rest_seconds"?: number | null,"sets"?: number,"target_rpe"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "routine_exercises_day_fkey"
      columns: ["plan_day_id","plan_id"]
isOneToOne: false
      referencedRelation: "plan_days"
      referencedColumns: ["id","plan_id"]
    },{
      foreignKeyName: "routine_exercises_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercises"
      referencedColumns: ["id"]
    }
                  ]
                },"workout_logs": {
                  Row: {
                    "client_id": string,"client_role": Database["public"]['Enums']["user_role"],"client_updated_at": string,"created_at": string,"finished_at": string | null,"id": string,"local_date": string,"notes": string | null,"plan_day_id": string,"plan_id": string,"started_at": string | null,"status": Database["public"]['Enums']["workout_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"finished_at"?: string | null,"id": string,"local_date": string,"notes"?: string | null,"plan_day_id": string,"plan_id": string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["workout_status"]
                  }
                  Update: {
                    "client_id"?: string,"client_role"?: Database["public"]['Enums']["user_role"],"client_updated_at"?: string,"created_at"?: string,"finished_at"?: string | null,"id"?: string,"local_date"?: string,"notes"?: string | null,"plan_day_id"?: string,"plan_id"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["workout_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_logs_client_fkey"
      columns: ["client_id","client_role"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","role"]
    }
                  ]
                },"workout_set_logs": {
                  Row: {
                    "client_id": string,"client_updated_at": string,"created_at": string,"exercise_name": string,"id": string,"plan_id": string,"reps": number,"routine_exercise_id": string,"rpe": number | null,"set_index": number,"weight_kg": number | null,"workout_log_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"client_updated_at"?: string,"created_at"?: string,"exercise_name": string,"id": string,"plan_id": string,"reps": number,"routine_exercise_id": string,"rpe"?: number | null,"set_index": number,"weight_kg"?: number | null,"workout_log_id": string
                  }
                  Update: {
                    "client_id"?: string,"client_updated_at"?: string,"created_at"?: string,"exercise_name"?: string,"id"?: string,"plan_id"?: string,"reps"?: number,"routine_exercise_id"?: string,"rpe"?: number | null,"set_index"?: number,"weight_kg"?: number | null,"workout_log_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_set_logs_log_fkey"
      columns: ["workout_log_id","client_id"]
isOneToOne: false
      referencedRelation: "workout_logs"
      referencedColumns: ["id","client_id"]
    }
                  ]
                }
          }
          Views: {
            "current_consents": {
                  Row: {
                    "granted": boolean,"granted_at": string,"policy_version": string,"purpose": Database["public"]['Enums']["consent_purpose"],"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "consents_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "account_storage_objects":
{ Args: { "p_limit"?: number,"p_user_id": string }; Returns: {
              "bucket_id": string,"name": string
            }[]
                           },
"advance_data_export":
{ Args: { "p_export_id": string,"p_files": number,"p_last_photo_id": string,"p_uploaded": boolean }; Returns: {
              "expires_at": string,"files": number
            }[]
                           },
"archive_plan":
{ Args: { "p_plan_id": string }; Returns: {
              "carbs_target_g": number | null,
"client_id": string | null,
"created_at": string,
"description": string | null,
"ends_on": string | null,
"fat_target_g": number | null,
"id": string,
"kcal_target": number | null,
"kind": Database["public"]['Enums']["plan_kind"],
"name": string,
"professional_id": string | null,
"protein_target_g": number | null,
"published_at": string | null,
"source_template_id": string | null,
"starts_on": string | null,
"status": Database["public"]['Enums']["plan_status"],
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "plans"
        isOneToOne: true
        isSetofReturn: false
      } },
"assign_checkin_template":
{ Args: { "p_client_id": string,"p_template_id": string,"p_weekday": number }; Returns: undefined
                           },
"assign_template":
{ Args: { "p_client_id": string,"p_starts_on"?: string,"p_template_id": string }; Returns: string
                           },
"cancel_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"claim_due_deletions":
{ Args: { "p_limit"?: number }; Returns: {
              "user_id": string
            }[]
                           },
"claim_push_messages":
{ Args: { "p_limit"?: number }; Returns: {
              "expo_token": string,"kind": Database["public"]['Enums']["notification_kind"],"locale": string,"notification_id": string,"token_id": string
            }[]
                           },
"claim_push_receipts":
{ Args: { "p_limit"?: number }; Returns: {
              "ticket_id": string
            }[]
                           },
"clear_checkin_assignment":
{ Args: { "p_client_id": string }; Returns: undefined
                           },
"complete_onboarding":
{ Args: { "p_full_name": string,"p_invitation_code"?: string,"p_locale"?: string,"p_role": Database["public"]['Enums']["user_role"],"p_specialties"?: (Database["public"]['Enums']["specialty"])[],"p_timezone"?: string }; Returns: Json
                           },
"create_invitation":
{ Args: Record<PropertyKey, never>; Returns: {
              "code": string,
"created_at": string,
"expires_at": string,
"id": string,
"professional_id": string,
"redeemed_at": string | null,
"redeemed_by": string | null,
"status": Database["public"]['Enums']["invitation_status"]
            }
                          SetofOptions: {
        from: "*"
        to: "invitations"
        isOneToOne: true
        isSetofReturn: false
      } },
"data_export_photos":
{ Args: { "p_export_id": string }; Returns: {
              "local_date": string,"photo_id": string,"pose": Database["public"]['Enums']["photo_pose"],"storage_path": string,"stored": boolean
            }[]
                           },
"delete_meal_completion":
{ Args: { "p_client_updated_at": string,"p_local_date": string,"p_meal_id": string }; Returns: undefined
                           },
"delete_set_log":
{ Args: { "p_client_updated_at": string,"p_routine_exercise_id": string,"p_set_index": number,"p_workout_log_id": string }; Returns: undefined
                           },
"duplicate_diet_meal":
{ Args: { "p_meal_id": string }; Returns: string
                           },
"duplicate_plan":
{ Args: { "p_name"?: string,"p_plan_id": string }; Returns: string
                           },
"duplicate_plan_day":
{ Args: { "p_day_id": string }; Returns: string
                           },
"duplicate_routine_exercise":
{ Args: { "p_exercise_id": string }; Returns: string
                           },
"end_link":
{ Args: { "p_link_id": string }; Returns: {
              "checkin_template_id": string | null,
"checkin_weekday": number | null,
"client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"created_at": string,
"ended_at": string | null,
"ended_by": string | null,
"id": string,
"invitation_id": string | null,
"professional_id": string,
"started_at": string | null,
"status": Database["public"]['Enums']["link_status"]
            }
                          SetofOptions: {
        from: "*"
        to: "client_links"
        isOneToOne: true
        isSetofReturn: false
      } },
"export_my_data":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_client_snapshot":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"get_dashboard":
{ Args: { "p_inactive_days"?: number }; Returns: {
              "adherence_7d": number,"adherence_computed_at": string,"checkins_overdue": number,"checkins_to_review": number,"client_id": string,"days_inactive": number,"flags": (string)[],"full_name": string,"last_activity_at": string,"last_checkin_at": string,"link_started_at": string
            }[]
                           },
"log_client_access":
{ Args: { "p_action": Database["public"]['Enums']["access_action"],"p_client_id": string,"p_resource_id"?: string }; Returns: undefined
                           },
"my_access_logs":
{ Args: Record<PropertyKey, never>; Returns: {
              "action": Database["public"]['Enums']["access_action"],"actor_name": string,"at": string,"id": number
            }[]
                           },
"my_announcements":
{ Args: Record<PropertyKey, never>; Returns: {
              "body": string,"id": string,"link": string,"title": string
            }[]
                           },
"my_professional":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"orphan_storage_objects":
{ Args: { "p_limit"?: number }; Returns: {
              "bucket_id": string,"name": string
            }[]
                           },
"preview_invitation":
{ Args: { "p_code": string }; Returns: Json
                           },
"publish_plan":
{ Args: { "p_plan_id": string }; Returns: {
              "carbs_target_g": number | null,
"client_id": string | null,
"created_at": string,
"description": string | null,
"ends_on": string | null,
"fat_target_g": number | null,
"id": string,
"kcal_target": number | null,
"kind": Database["public"]['Enums']["plan_kind"],
"name": string,
"professional_id": string | null,
"protein_target_g": number | null,
"published_at": string | null,
"source_template_id": string | null,
"starts_on": string | null,
"status": Database["public"]['Enums']["plan_status"],
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "plans"
        isOneToOne: true
        isSetofReturn: false
      } },
"read_announcement":
{ Args: { "p_id": string }; Returns: undefined
                           },
"record_consent":
{ Args: { "p_granted": boolean,"p_policy_version": string,"p_purpose": Database["public"]['Enums']["consent_purpose"],"p_source"?: string,"p_text_hash"?: string }; Returns: {
              "granted": boolean,
"granted_at": string,
"id": number,
"policy_version": string,
"purpose": Database["public"]['Enums']["consent_purpose"],
"source": string,
"text_hash": string | null,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "consents"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_push_receipts":
{ Args: { "p_receipts": Json }; Returns: undefined
                           },
"record_push_results":
{ Args: { "p_results": Json }; Returns: undefined
                           },
"redeem_invitation":
{ Args: { "p_code": string }; Returns: Json
                           },
"register_push_token":
{ Args: { "p_device_label"?: string,"p_expo_token": string,"p_platform": string }; Returns: string
                           },
"reorder_checkin_questions":
{ Args: { "p_question_ids": (string)[],"p_template_id": string }; Returns: undefined
                           },
"reorder_diet_meals":
{ Args: { "p_day_id": string,"p_meal_ids": (string)[] }; Returns: undefined
                           },
"reorder_plan_days":
{ Args: { "p_day_ids": (string)[],"p_plan_id": string }; Returns: undefined
                           },
"reorder_routine_exercises":
{ Args: { "p_day_id": string,"p_exercise_ids": (string)[] }; Returns: undefined
                           },
"replace_checkin_question":
{ Args: { "p_config": Json,"p_help": string,"p_label": string,"p_question_id": string,"p_required": boolean,"p_type": Database["public"]['Enums']["question_type"] }; Returns: string
                           },
"report_content":
{ Args: { "p_client_id"?: string,"p_details"?: string,"p_photo_id"?: string,"p_reason": Database["public"]['Enums']["report_reason"] }; Returns: undefined
                           },
"request_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"request_data_export":
{ Args: Record<PropertyKey, never>; Returns: {
              "expires_at": string,"files": number,"id": string,"user_id": string
            }[]
                           },
"request_photo_access":
{ Args: { "p_photo_id": string }; Returns: string
                           },
"review_checkin":
{ Args: { "p_checkin_id": string,"p_feedback"?: string }; Returns: {
              "client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"client_updated_at": string,
"created_at": string,
"due_on": string,
"id": string,
"professional_feedback": string | null,
"professional_id": string,
"reviewed_at": string | null,
"status": Database["public"]['Enums']["checkin_status"],
"submitted_at": string | null,
"template_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "checkins"
        isOneToOne: true
        isSetofReturn: false
      } },
"revoke_invitation":
{ Args: { "p_id": string }; Returns: {
              "code": string,
"created_at": string,
"expires_at": string,
"id": string,
"professional_id": string,
"redeemed_at": string | null,
"redeemed_by": string | null,
"status": Database["public"]['Enums']["invitation_status"]
            }
                          SetofOptions: {
        from: "*"
        to: "invitations"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_as_template":
{ Args: { "p_name"?: string,"p_plan_id": string }; Returns: string
                           },
"search_exercises":
{ Args: { "p_limit"?: number,"p_query"?: string }; Returns: {
              "equipment": string,"id": string,"instructions": string,"is_own": boolean,"muscle_group": string,"name": string,"source": string,"video_url": string
            }[]
                           },
"search_foods":
{ Args: { "p_limit"?: number,"p_query"?: string }; Returns: {
              "brand": string,"carbs_100g": number,"fat_100g": number,"fiber_100g": number,"id": string,"is_own": boolean,"kcal_100g": number,"name": string,"protein_100g": number,"source": string
            }[]
                           },
"submit_checkin":
{ Args: { "p_answers": Json,"p_checkin_id": string,"p_submitted_at"?: string }; Returns: {
              "client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"client_updated_at": string,
"created_at": string,
"due_on": string,
"id": string,
"professional_feedback": string | null,
"professional_id": string,
"reviewed_at": string | null,
"status": Database["public"]['Enums']["checkin_status"],
"submitted_at": string | null,
"template_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "checkins"
        isOneToOne: true
        isSetofReturn: false
      } },
"upsert_meal_completion":
{ Args: { "p_client_updated_at": string,"p_id": string,"p_local_date": string,"p_meal_id": string,"p_status": Database["public"]['Enums']["completion_status"] }; Returns: {
              "client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"client_updated_at": string,
"created_at": string,
"id": string,
"local_date": string,
"meal_id": string,
"plan_id": string,
"status": Database["public"]['Enums']["completion_status"]
            }
                          SetofOptions: {
        from: "*"
        to: "meal_completions"
        isOneToOne: true
        isSetofReturn: false
      } },
"upsert_measurement":
{ Args: { "p_client_updated_at": string,"p_id": string,"p_local_date": string,"p_note"?: string,"p_type": Database["public"]['Enums']["measure_type"],"p_value": number }; Returns: {
              "client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"client_updated_at": string,
"created_at": string,
"id": string,
"local_date": string,
"note": string | null,
"type": Database["public"]['Enums']["measure_type"],
"value": number
            }
                          SetofOptions: {
        from: "*"
        to: "body_measurements"
        isOneToOne: true
        isSetofReturn: false
      } },
"upsert_set_logs":
{ Args: { "p_sets": Json }; Returns: {
              "client_id": string,
"client_updated_at": string,
"created_at": string,
"exercise_name": string,
"id": string,
"plan_id": string,
"reps": number,
"routine_exercise_id": string,
"rpe": number | null,
"set_index": number,
"weight_kg": number | null,
"workout_log_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "workout_set_logs"
        isOneToOne: false
        isSetofReturn: true
      } },
"upsert_workout_log":
{ Args: { "p_client_updated_at": string,"p_finished_at": string,"p_id": string,"p_local_date": string,"p_notes"?: string,"p_plan_day_id": string,"p_started_at": string,"p_status": Database["public"]['Enums']["workout_status"] }; Returns: {
              "client_id": string,
"client_role": Database["public"]['Enums']["user_role"],
"client_updated_at": string,
"created_at": string,
"finished_at": string | null,
"id": string,
"local_date": string,
"notes": string | null,
"plan_day_id": string,
"plan_id": string,
"started_at": string | null,
"status": Database["public"]['Enums']["workout_status"]
            }
                          SetofOptions: {
        from: "*"
        to: "workout_logs"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "access_action": "view_client"|"view_photo"|"view_measurements"|"view_checkin"|"export_data","checkin_status": "pending"|"submitted"|"reviewed","completion_status": "done"|"skipped","consent_purpose": "terms"|"privacy_policy"|"health_data"|"progress_photos"|"analytics","invitation_status": "pending"|"redeemed"|"expired"|"revoked","link_status": "pending"|"active"|"ended","meal_type": "breakfast"|"mid_morning"|"lunch"|"snack"|"dinner"|"other","measure_type": "weight"|"waist"|"hip"|"chest"|"arm"|"thigh"|"body_fat_pct","notification_kind": "checkin_due"|"plan_published"|"client_inactive"|"invitation_redeemed"|"reminder","notification_status": "queued"|"sent"|"failed"|"cancelled","photo_pose": "front"|"side"|"back","plan_kind": "diet"|"routine","plan_status": "draft"|"active"|"archived","question_type": "scale"|"number"|"yes_no"|"single_choice"|"multi_choice"|"text","report_reason": "sexual"|"minor"|"harassment"|"danger"|"impersonation"|"privacy"|"other","sex": "female"|"male"|"other"|"unspecified","specialty": "nutrition"|"training","user_role": "professional"|"client","workout_status": "in_progress"|"completed"|"skipped"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "access_action": ["view_client", "view_photo", "view_measurements", "view_checkin", "export_data"],"checkin_status": ["pending", "submitted", "reviewed"],"completion_status": ["done", "skipped"],"consent_purpose": ["terms", "privacy_policy", "health_data", "progress_photos", "analytics"],"invitation_status": ["pending", "redeemed", "expired", "revoked"],"link_status": ["pending", "active", "ended"],"meal_type": ["breakfast", "mid_morning", "lunch", "snack", "dinner", "other"],"measure_type": ["weight", "waist", "hip", "chest", "arm", "thigh", "body_fat_pct"],"notification_kind": ["checkin_due", "plan_published", "client_inactive", "invitation_redeemed", "reminder"],"notification_status": ["queued", "sent", "failed", "cancelled"],"photo_pose": ["front", "side", "back"],"plan_kind": ["diet", "routine"],"plan_status": ["draft", "active", "archived"],"question_type": ["scale", "number", "yes_no", "single_choice", "multi_choice", "text"],"report_reason": ["sexual", "minor", "harassment", "danger", "impersonation", "privacy", "other"],"sex": ["female", "male", "other", "unspecified"],"specialty": ["nutrition", "training"],"user_role": ["professional", "client"],"workout_status": ["in_progress", "completed", "skipped"]
          }
        }
} as const
