# Backend Service

The Backend Service is the core AI and application layer of the **Engineering Knowledge Assistant**.

It is implemented using **FastAPI** and is responsible for:

- Receiving user questions from the Streamlit frontend
- Generating query embeddings
- Performing hybrid retrieval
- Applying threshold-based routing
- Generating answers using Internal RAG
- Falling back to web search when internal knowledge is insufficient
- Retrieving relevant document images
- Running the document ingestion pipeline
- Communicating with PostgreSQL + pgvector
- Integrating with OpenAI, Serper API, and Azure Blob Storage

---

## Backend Workflow

```text
Frontend
   │
   │ POST /chat
   ▼
FastAPI /chat Endpoint
   │
   ▼
Agent Service
   │
   ├── Generate Query Embedding
   │
   ├── Hybrid Retrieval
   │
   ├── Check Retrieval Score
   │
   ├── Internal RAG
   │       or
   └── Web Search Fallback
           │
           ▼
     Answer + Sources
```

The routing decision is based on the configured retrieval-score threshold.

```text
Score ≥ Threshold  → Internal RAG
Score < Threshold  → Web Search Fallback
```

---

## Project Structure

```text
backend-service/
│
├── app/
│   ├── agent/            # Agent orchestration and routing
│   ├── api/              # FastAPI endpoints
│   ├── chunking/         # Document chunking logic
│   ├── database/         # Database session and configuration
│   ├── ingestion/        # PDF/DOCX ingestion pipeline
│   ├── repositories/     # Database repository implementations
│   ├── retrieval/        # Text and image retrieval
│   ├── schemas/          # API request/response schemas
│   └── main.py           # FastAPI application entry point
│
├── scripts/
│   └── ingest_documents.py
│
├── tests/
├── Dockerfile
├── requirements.txt
└── README.md
```

---

## Configuration

Create a local `.env` file with the required environment variables.

Typical configuration includes:

```env
DATABASE_URL=...
OPENAI_API_KEY=...
SERPER_API_KEY=...
AZURE_STORAGE_CONNECTION_STRING=...

REPOSITORY_TYPE=postgres
TOP_K=5
RETRIEVAL_SCORE_THRESHOLD=0.30
```

> Do not commit real API keys, passwords, connection strings, or `.env` files to Git.

---

## Run Locally

Create and activate a virtual environment:

```cmd
python -m venv .venv
.venv\Scripts\activate
```

Install dependencies:

```cmd
pip install -r requirements.txt
```

Start the FastAPI application:

```cmd
uvicorn app.main:app --reload
```

The backend runs at:

```text
http://127.0.0.1:8000
```

Verify the health endpoint:

```cmd
curl http://127.0.0.1:8000/health
```

---

## Chat API

The frontend sends questions to:

```http
POST /chat
```

Example request:

```json
{
  "question": "What is combustible dust?"
}
```

The backend processes the question and returns an answer together with supporting route and source information.

---

## Document Ingestion

Document ingestion is executed as an offline backend workflow.

Before running ingestion, ensure:

- The database is running
- `DATABASE_URL` is configured
- OpenAI credentials are configured
- Azure Blob Storage credentials are configured

Run:

```cmd
python -m scripts.ingest_documents
```

The ingestion pipeline:

```text
Azure Blob Storage
        ↓
Load PDF / DOCX
        ↓
Parse Text & Structure
        ↓
Structure-Aware Chunking
        ↓
Extract Images
        ↓
Generate Captions
        ↓
Generate Embeddings
        ↓
Store Metadata, Chunks & Embeddings
        ↓
PostgreSQL + pgvector
```

Extracted images are stored in Azure Blob Storage while searchable metadata and embeddings are stored in PostgreSQL.

---

## Retrieval

Text retrieval uses **hybrid search**:

- Dense vector similarity using `pgvector`
- Keyword search using PostgreSQL Full-Text Search

Image retrieval uses semantic similarity over image-caption embeddings.

---

## Testing

Run the backend test suite using:

```cmd
pytest
```

Tests cover major backend components such as:

- Chunk cleaning
- Structure analysis
- Chunk building
- Validation
- Retrieval behaviour
- Backend service logic

---

## Docker

Build the backend image:

```cmd
docker build -t chanmyae99/knowledge-assistant-backend:1.0 .
```

Run the container:

```cmd
docker run -p 8000:8000 chanmyae99/knowledge-assistant-backend:1.0
```

The published Docker Hub image is:

```text
chanmyae99/knowledge-assistant-backend:1.0
```

---

## Kubernetes

In Kubernetes, the backend is deployed through:

```text
kubernetes/backend/deployment.yaml
kubernetes/backend/service.yaml
```

The deployment uses:

- 3 backend replicas
- RollingUpdate strategy
- `minReadySeconds`
- ConfigMap configuration
- Kubernetes Secrets
- Internal communication through `backend-service`

The frontend communicates with the backend using:

```text
http://backend-service:8000
```

---

## Notes

- The Backend Service is stateless and can be scaled horizontally.
- PostgreSQL data is managed by the Database Service.
- Original documents and extracted images are stored in Azure Blob Storage.
- Web Search fallback is used only when internal retrieval confidence is below the configured threshold.
