"""
Dance attempts API. Routes (registered in zpi_app/urls.py):

    GET     /api/dance-attempts/                     list the current user's attempts
    GET     /api/dance-attempts/{id}/                retrieve a single attempt
    POST    /api/dance-attempts/                     create a new attempt (multipart upload)
    DELETE  /api/dance-attempts/{id}/                delete an attempt
    POST    /api/dance-attempts/{id}/reanalyze/      reanalyze an existing attempt (recalculates score and score_details)
    GET     /api/dance-attempts/{id}/status/         retrieve the status of an attempt (for polling)
    GET     /api/dance-attempts/{id}/stream/         the recording file (owner only, Range support for seeking)
"""
import mimetypes

from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework import viewsets, mixins, status

from . import services
from .models import DanceAttempt
from .serializers import DanceAttemptDetailSerializer, DanceAttemptSerializer, DanceAttemptUploadSerializer
from core.validators import parse_positive_int_param
from core.streaming import stored_file_response


class DanceAttemptViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet
):
    # Default fallback serializer
    serializer_class = DanceAttemptSerializer
    
    action_serializers = {
        'retrieve': DanceAttemptDetailSerializer,
        'create': DanceAttemptSerializer,
        'reanalyze': DanceAttemptSerializer,
    }

    def get_serializer_class(self):
        """Returns the serializer class based on the action being performed."""
        return self.action_serializers.get(self.action, self.serializer_class)

    def get_queryset(self):
        """
        Returns the queryset of DanceAttempt objects for the current user, optionally 
        filtered by a reference video id, and annotated with score differences.
        """
        video_id = parse_positive_int_param(
            self.request.query_params.get('video_id'), 
            param_name='video_id'
        )

        return services.get_attempts_for_user_with_score_diffs(self.request.user, video_id=video_id)

    def list(self, request, *args, **kwargs):
        """GET /api/dance-attempts/"""
        queryset = self.get_queryset()
        queryset = queryset.defer('json_analysis', 'score_details')
        
        video_id = request.query_params.get('video_id')
        if video_id and video_id.isdigit():
            queryset = queryset.filter(reference_video_id=video_id)

        self.queryset = queryset
        
        # mixin super() will handle pagination, serialization, http response
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        """POST /api/dance-attempts/"""
        input_serializer = DanceAttemptUploadSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)

        try:
            attempt = services.create_attempt(
                user=request.user,
                reference_video_id=input_serializer.validated_data['reference_video_id'],
                recording=input_serializer.validated_data['recording'],
                mediapipe_data=input_serializer.validated_data.get('mediapipe_data'),
                is_mirrored=input_serializer.validated_data.get('is_mirrored', False),
            )
        except services.VideoNotReadyError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)

        out_serializer = self.get_serializer(attempt)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        """
        Overrides the default mixin behavior to route deletion through the service.
        """
        services.delete_attempt(attempt=instance)

    @action(detail=True, methods=['post'])
    def reanalyze(self, request, pk=None):
        """POST /api/dance-attempts/{id}/reanalyze/"""
        attempt = self.get_object()
        attempt = services.reanalyze_attempt(attempt=attempt)
        out_serializer = self.get_serializer(attempt)
        return Response(out_serializer.data, status=status.HTTP_202_ACCEPTED)

    @action(detail=True, methods=['get'])
    def status(self, request, pk=None):
        """GET /api/dance-attempts/{id}/status/"""
        attempt = get_object_or_404(
            DanceAttempt.objects.filter(user=request.user).only('id', 'status', 'is_normalized'),
            pk=pk,
        )
        return Response(
            {'status': attempt.status, 'is_normalized': attempt.is_normalized},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=['get'])
    def stream(self, request, pk=None):
        """GET /api/dance-attempts/{id}/stream/: my recording, with Range support so the player can seek."""
        # Filter by user so someone else's attempt is 404 (recordings are private),
        # and only fetch the fields needed for streaming (skipping json_analysis / score_details / subqueries).
        attempt = get_object_or_404(
            DanceAttempt.objects.filter(user=request.user).only('id', 'recording', 'reference_title'),
            pk=pk,
        )
        if not attempt.recording:
            raise Http404
        file_name = attempt.recording.name
        return stored_file_response(
            request,
            attempt.recording,
            mimetypes.guess_type(file_name)[0] or 'application/octet-stream',
            as_attachment=request.query_params.get('download') == '1',
            filename=f'{attempt.reference_title}.{file_name.rsplit(".", 1)[-1]}',
        )
