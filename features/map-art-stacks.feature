Feature: Near copies of map art stacked
  As a player browsing map art
  I want a picture sent several times, a few pixels apart, to show once
  So that the gallery isn't full of copies, while I can still see each copy and what differs

  Maps that show the same picture but for a few pixels (a map made again, a
  marker that moved, a signature added) stack as one photo, the original in
  front (ADR-049 section 17). In a browser paired with a trusted account,
  Arrange unstacks pictures that only look alike and stacks the ones that are
  the same, for everyone.

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: Near copies show as one photo with their count, and the viewer steps through them
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And the app is open
    When I open the Map Art page
    Then "Sunset" shows as a stack of 3, and its copies have no photo of their own
    When I open the photo "Sunset"
    Then the viewer says "The original, 1 of 3"
    When I choose "Next copy" in the viewer
    Then the viewer says "Copy 2 of 3" and shows "Sunset (copy)"
    When I choose "Mark differences" in the viewer
    Then the pixels where the copy differs from the original are marked, the rest dimmed

  @map-art @keyboard
  Scenario: The up and down arrows go through a stack's copies
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset" with the keyboard
    And I press the down arrow in the viewer
    Then the viewer says "Copy 2 of 3" and shows "Sunset (copy)"
    When I press the up arrow in the viewer
    Then the viewer says "The original, 1 of 3" and shows "Sunset"

  @map-art @touch
  Scenario: On a phone a stack's copies are stepped through with taps
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I open the Map Art page
    And I tap the photo "Sunset"
    And I tap "Next copy" in the viewer
    Then the viewer says "Copy 2 of 3" and shows "Sunset (copy)"
    And the viewer's copy buttons are at least 44 pixels high

  @map-art
  Scenario: Arrange unstacks pictures that are different, and stacks pictures that are the same
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I choose "Unstack" on the photo "Sunset"
    Then "Sunset", "Sunset (copy)" and "Sunset again" each show on their own
    And the sync Worker was told to set 3 photos apart
    When I pick "Water 1"
    And I pick "Water 2"
    And I choose "Stack" in the arrange bar
    Then the photo "Water 2" holds "Water 1" behind it, a stack of 2
    And the sync Worker was told to stack 2 photos

  @map-art @error
  Scenario: An unstack that cannot reach the sync Worker is told, and the stack stays
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And this browser is paired with a trusted account
    And the sync Worker cannot be reached
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I choose "Unstack" on the photo "Sunset"
    Then I should see the message "Couldn’t save. Check your connection and try again."
    And "Sunset" shows as a stack of 3, and its copies have no photo of their own

  @map-art @sync
  Scenario: A near copy the game mod sends is stacked, and an unstack is still there after a reload
    Given a trusted player's game mod sent "Sunset" and a near copy of it
    And this browser is paired with the trusted player's account
    And the app is open
    When I open the Map Art page
    Then the pictures the game mod sent show as one stack of 2
    When I turn on Arrange
    And I choose "Unstack" on the stack
    And I open the Map Art page again
    Then "Sunset" and "Sunset (copy)" each show on their own

  @map-art
  Scenario: Stacking and unstacking halfway down a gallery keeps my place and shows the photo
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I scroll halfway down the Map Art page
    And I pick two visible pictures and stack them
    Then the stacked photo is visible in the window, clear of the bars, with focus
    And the page stayed near where I was
    When I choose "Unstack" on the stack
    Then the unstacked photo is visible in the window, clear of the bars, with focus
    And the page stayed near where I was

  @map-art
  Scenario: Automatic hands a hand-unstacked photo back to automatic near-copy stacking
    Given players sent "Sunset" and two near copies of it, and three pictures of water
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I choose "Unstack" on the photo "Sunset"
    Then "Sunset", "Sunset (copy)" and "Sunset again" each show on their own
    When I choose "Automatic" on the photo "Sunset"
    And I choose "Automatic" on the photo "Sunset (copy)"
    And I choose "Automatic" on the photo "Sunset again"
    Then "Sunset" shows as a stack of 3, and its copies have no photo of their own
    And the sync Worker was told to hand 1 photo back to automatic stacking
