# Certificate PDF renderer

A [Gotenberg](https://gotenberg.dev) container (LibreOffice inside) that turns
the filled Word certificate and mark sheet into PDF. The CRM fills the .docx
itself; this service only converts it, using the fonts baked into the image.

## Fonts

1. Copy every font file the templates use into `fonts/`.
2. In the CRM, open **Certificates → Templates** and click the check icon on a
   template: it lists the font names the template asks for. Each one must be
   installed, or LibreOffice uses a substitute and the layout shifts.
3. The build prints the installed font families (`fc-list`). Compare the names.

## Deploy to Cloud Run (asia-southeast1)

```sh
PROJECT=<gcp-project-id>
REGION=asia-southeast1
IMAGE=$REGION-docker.pkg.dev/$PROJECT/certificates/pdf-renderer:$(date +%Y%m%d-%H%M)

gcloud artifacts repositories create certificates --repository-format=docker \
  --location=$REGION --project=$PROJECT   # first time only
gcloud builds submit services/pdf-renderer --tag "$IMAGE" --project=$PROJECT

gcloud run deploy cert-pdf-renderer --image "$IMAGE" --project=$PROJECT --region=$REGION \
  --memory=2Gi --cpu=2 --concurrency=4 --timeout=180 --min-instances=0 --max-instances=3 \
  --allow-unauthenticated \
  --set-env-vars=GOTENBERG_API_BASIC_AUTH_USERNAME=crm \
  --set-secrets=GOTENBERG_API_BASIC_AUTH_PASSWORD=cert-pdf-renderer-password:latest
```

`--allow-unauthenticated` only opens the Cloud Run front door; every request
still needs the basic auth password.

Then set in the CRM's environment:

```
CERT_PDF_RENDERER_URL=https://cert-pdf-renderer-xxxxx.asia-southeast1.run.app
CERT_PDF_RENDERER_USERNAME=crm
CERT_PDF_RENDERER_PASSWORD=<same secret>
```

## Run locally

```sh
docker build -t cert-pdf-renderer services/pdf-renderer
docker run --rm -p 3000:3000 -e PORT=3000 \
  -e GOTENBERG_API_BASIC_AUTH_USERNAME=crm -e GOTENBERG_API_BASIC_AUTH_PASSWORD=dev \
  cert-pdf-renderer
# CERT_PDF_RENDERER_URL=http://localhost:3000
```
