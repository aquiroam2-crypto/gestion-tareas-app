# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

# Gestión de Tareas App

## Despliegue en Cloud Run

### Backend
1. Construir imagen:
   docker build -t REGION-docker.pkg.dev/PROJECT/REPO/gestion-back:latest ./server
2. Establecer variables en Cloud Run:
   - JWT_SECRET=<valor fuerte>
   - CORS_ORIGINS=https://FRONTEND_DOMAIN
   - (Opcional) GCS_BUCKET=<bucket> GCS_PREFIX=uploads/
3. Desplegar:
   gcloud run deploy gestion-back --image REGION-docker.pkg.dev/PROJECT/REPO/gestion-back:latest --platform managed --set-env-vars JWT_SECRET=... --allow-unauthenticated

### Frontend
1. Build con API del backend:
   docker build -t REGION-docker.pkg.dev/PROJECT/REPO/gestion-front:latest --build-arg VITE_API_URL=https://<BACKEND_URL>/api .
2. Desplegar en Cloud Run:
   gcloud run deploy gestion-front --image REGION-docker.pkg.dev/PROJECT/REPO/gestion-front:latest --platform managed --allow-unauthenticated

### Verificaciones
- GET https://BACKEND_URL/api/health -> ok:true
- Registro/Login desde frontend (ver logs [REGISTER][BODY], [LOGIN][BODY])
- PDF tarea y entrega cargan (iframe muestra archivo real)
- SSE notificaciones: GET https://BACKEND_URL/api/debug/sse?email=<correo> -> clients>0

### Notas
- Al reiniciar/redeploy se pierde estado en memoria (mock). Para persistencia usar DB/gcs.
- Endpoints /api/debug/* sólo para diagnóstico; ocultar en producción.
- Frontend usa variable VITE_API_URL en build, no en tiempo de ejecución.

# Despliegue automatizado con Cloud Build

## Backend
Usa Cloud Build con `cloudbuild-backend.yaml`:
- Sustituye JWT_SECRET y URL del frontend en CORS_ORIGINS.
- Ejecuta Build: Cloud Build -> Run build -> Config file: cloudbuild-backend.yaml.
- Resultado: servicio Cloud Run `gestorbackend` desplegado.

## Frontend
Usa `cloudbuild-frontend.yaml`:
- Sustituye `gestorbackend-URL_REEMPLAZAR` por la URL del backend (https://<servicio>.run.app).
- Ejecuta Build: Cloud Build -> Run build -> Config file: cloudbuild-frontend.yaml.
- Resultado: servicio Cloud Run `gestorfrontend` desplegado.

## Validación
- Frontend: abrir la URL y usar “Probar API”.
- Backend: https://<backend>/api/health debe responder ok:true.
- Registro, login, tareas, PDFs, calificaciones y notificaciones deben funcionar.
