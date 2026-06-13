from http.server import HTTPServer, BaseHTTPRequestHandler

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        print(self.path)
        self.send_response(200)
        self.end_headers()

    def do_POST(self):
        print(self.path)
        self.send_response(200)
        self.end_headers()

    def do_PUT(self):
        print(self.path)
        self.send_response(200)
        self.end_headers()

    def do_DELETE(self):
        print(self.path)
        self.send_response(200)
        self.end_headers()

if __name__ == "__main__":
    server = HTTPServer(("", 80), RequestHandler)
    print("Listening on :80...")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()
