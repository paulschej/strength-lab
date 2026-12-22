# Guía paso a paso: Desplegar Strength Lab (Supabase + GitHub + Render)

Esta arquitectura está diseñada con **seguridad real**:
- **Login privado** con Supabase Auth (y registro público desactivado para que solo tú puedas entrar).
- **Row-Level Security (RLS)** estricto en las 4 tablas de Postgres (`exercises`, `exercise_muscles`, `sessions`, `set_logs`) y acceso `anon` revocado.
- **Sin `service_role` key en Render**: el servidor envía el JWT de tu sesión en cookies `HttpOnly + Secure + SameSite=Lax`, así Postgres valida tu identidad en cada consulta.
- **Cabeceras de seguridad HTTP** (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`) y **rate-limit** contra intentos de fuerza bruta en `/api/auth/login`.

---

## Paso 1: Configurar Supabase (Base de datos + Auth + RLS)

1. Entra a [supabase.com](https://supabase.com) y haz clic en **New Project**.
   - Nombre: `strength-lab`
   - Contraseña de base de datos: guárdala en un gestor seguro (no la necesitarás en Render).
   - Región: elige la más cercana (ej. `US East`).
2. **Crea tu usuario privado y cierra el registro público**:
   - En el menú izquierdo ve a **Authentication → Sign In / Providers** (o **Settings → User Signups**).
   - Desactiva **Allow new users to sign up** → **Save**. *(Así nadie más podrá crear cuenta en tu app).*
   - Ve a **Authentication → Users → Add User → Create new user**.
   - Ingresa tu correo, una contraseña fuerte y marca **Auto Confirm User** → **Create user**.
3. **Crea las tablas y activa el RLS**:
   - Ve a **SQL Editor → New Query**.
   - Copia y pega todo el contenido de `supabase/01_schema_rls.sql` y haz clic en **Run**.
   - Debe mostrar `Success. No rows returned`.
4. **Migra tus 101 ejercicios, 228 relaciones y tu sesión `S01_LEGS`**:
   - En **SQL Editor → New Query**, copia y pega todo el contenido de `supabase/02_seed_data.sql` y haz clic en **Run**.
   - Automáticamente detectará tu usuario creado en el paso 2 y le asignará todo el catálogo y tu sesión inicial.
   - *(Opcional)* Verifica en **Table Editor** que aparezcan `101` filas en `exercises`, `228` en `exercise_muscles`, `1` en `sessions` y `25` en `set_logs`, y que las 4 tablas muestren el escudo de **RLS Enabled**.
5. **Copia tus 2 credenciales públicas**:
   - Ve a **Project Settings → API** (o **API Keys**).
   - Copia:
     1. **Project URL** (`https://xxxx.supabase.co`) → será `SUPABASE_URL`.
     2. **Publishable key** (o `anon` `public` key) → será `SUPABASE_ANON_KEY`.
   - ⚠️ **NUNCA** uses ni copies la `service_role` / `secret` key.

---

## Paso 2: Subir el proyecto a GitHub (repositorio privado)

El repositorio Git ya quedó inicializado dentro de `training-app/` con `.gitignore` protegiendo `.env` y `data/training.db`.

1. Entra a [github.com/new](https://github.com/new).
2. Crea un repositorio nuevo:
   - Nombre: `strength-lab`
   - Visibilidad: **Private** (recomendado).
   - **No** marques README, `.gitignore` ni licencia (ya los tienes localmente).
3. En tu terminal de Mac, ejecuta:
   ```bash
   cd "/Users/paulhaddad/Library/CloudStorage/OneDrive-UniversidaddelaSabana/Training/training-app"
   git remote add origin https://github.com/TU_USUARIO/strength-lab.git
   git branch -M main
   git push -u origin main
   ```
   *(Reemplaza `TU_USUARIO` por tu usuario de GitHub).*

---

## Paso 3: Desplegar en Render

1. Entra a [dashboard.render.com](https://dashboard.render.com).
2. Haz clic en **New + → Web Service** (o **Blueprint** si quieres que lea `render.yaml` automáticamente).
3. Conecta tu repositorio privado **`strength-lab`** de GitHub.
4. Verifica esta configuración (si eliges Web Service manual):
   - **Runtime**: `Python 3`
   - **Branch**: `main`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app_wsgi:application --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60`
   - **Instance Type**: `Free`
   - **Health Check Path**: `/api/health`
5. En la sección **Environment Variables**, agrega exactamente estas 2 variables:
   - `SUPABASE_URL` = tu Project URL de Supabase (`https://xxxx.supabase.co`)
   - `SUPABASE_ANON_KEY` = tu Publishable / anon key de Supabase
6. Haz clic en **Create Web Service**.
   - En ~1–2 minutos Render construirá el servicio y te dará tu URL segura con HTTPS: `https://strength-lab-xxxx.onrender.com`.

---

## Paso 4: Verificar y agregar al celular (PWA)

1. Abre tu URL `https://strength-lab-xxxx.onrender.com`.
2. Debe aparecer la pantalla de **Sign In** (si intentas abrir `/api/sessions` sin iniciar sesión, responderá `401 Authentication required`).
3. Inicia sesión con el correo y contraseña que creaste en Supabase.
4. Verifica que aparezcan tu sesión `S01_LEGS`, el Dashboard, el Mapa Muscular y los 101 ejercicios.
5. **En tu iPhone (Safari)**: toca el botón **Compartir → Agregar a pantalla de inicio** (*Add to Home Screen*).
   **En Android (Chrome)**: toca el menú `⋮` → **Instalar aplicación / Agregar a pantalla principal**.

---

## Notas útiles

- **Plan Free de Render**: tras ~15 minutos sin uso, el servidor "duerme" y la primera vez que lo abras en el gimnasio tarda ~20–30 segundos en despertar. Después funciona instantáneo toda la sesión.
- **Seguir editando y actualizando**: cada vez que hagamos mejoras aquí, solo haces:
  ```bash
  git add .
  git commit -m "Mejora ..."
  git push
  ```
  y Render despliega la nueva versión automáticamente en ~1 minuto.
